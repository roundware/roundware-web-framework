import { IAudioContext } from "standardized-audio-context";
import { AssetPool } from "./assetPool";
import { Playlist } from "./playlist";
import { Roundware, AssetPriorityType } from "./roundware";
import { Coordinates, GeoListenModeType, IMixParams } from "./types";
import { IAssetData, IDecoratedAsset } from "./types/asset";

import { coordsToPoints } from "./utils";
import { getPlatform } from "./platform";
import { SpeakerEngine } from "./speaker/speaker_engine";

export const GeoListenMode: {
  DISABLED: GeoListenModeType;
  MANUAL: GeoListenModeType;
  AUTOMATIC: GeoListenModeType;
} = Object.freeze({
  DISABLED: 0,
  MANUAL: 1,
  AUTOMATIC: 2,
});

export class Mixer {
  playing: boolean;

  private _client: Roundware;
  private _prefetchSpeakerAudio: any | boolean;

  mixParams: IMixParams;
  playlist: Playlist | undefined;
  speakerEngine: SpeakerEngine | undefined;
  assetPool: AssetPool;

  audioContext: IAudioContext;

  constructor({
    client,
    listenerLocation,
    filters,
    sortMethods = [],
    mixParams = {},
  }: {
    client: Roundware;
    listenerLocation: Coordinates;
    filters?: (
      asset: IDecoratedAsset,
      mixParams: IMixParams
    ) => AssetPriorityType;
    sortMethods?: string[];
    mixParams: IMixParams;
  }) {
    this.playing = false;

    this._client = client;

    const assets: IAssetData[] = client.assets();
    const timedAssets = client.timedAssets();

    // The listener's place is kept only as listenerPoint, which location
    // updates change. A listenerLocation left in mixParams (the client's
    // starting options carry one) would be applied again whenever mixParams
    // is, as by initContext, putting the listener back where they started:
    // speakers there loaded, the ones nearby released and loaded again.
    const { listenerLocation: _start, ...rest } = mixParams;
    this.mixParams = {
      listenerPoint: coordsToPoints({
        latitude: listenerLocation.latitude!,
        longitude: listenerLocation.longitude!,
      }),
      ...rest,
    };

    this.assetPool = new AssetPool({
      assets,
      timedAssets,
      filterChain: filters,
      sortMethods,
      mixParams: this.mixParams,
    });
    this.audioContext = getPlatform().createAudioContext();
    // While the system has the audio (a call, Siri, another app), the mix
    // holds: the playlist's timers would otherwise go on through recordings
    // nobody hears. `playing` stays true; listening carries on after.
    getPlatform().onAudioInterruption?.((event) => {
      if (!this.playing) return;
      if (event === "began") {
        this.playlist?.pause();
        this.speakerEngine?.stop();
      } else {
        this.playlist?.play();
        this.speakerEngine?.play();
      }
    });
  }

  updateParams({ listenerLocation, ...params }: IMixParams) {
    if (listenerLocation) {
      params.listenerPoint = coordsToPoints({
        latitude: listenerLocation.latitude!,
        longitude: listenerLocation.longitude!,
      });
    }
    this.mixParams = { ...this.mixParams, ...params };
    this.assetPool?.setOrdering(params.ordering);
    this.playlist?.updateParams(params);

    // Create the SpeakerEngine on the first location update so that
    // nearby speaker audio can be prefetched before the user presses play.
    // The AudioContext starts suspended but XHR downloads and decodeAudioData
    // both work in that state — only actual playback requires a running context.
    this.initSpeakers();
    this.speakerEngine?.updateParams?.(this.mixParams);
  }
  /**
   * @param  {number} trackId
   */
  skipTrack(trackId: number) {
    if (this.playlist) this.playlist.skip(trackId);
  }

  /** Skip what every track is playing (Playlist.skip). */
  skip() {
    if (this.playlist) this.playlist.skip();
  }

  /** Replay the asset that most recently started (Playlist.replay). */
  replay() {
    if (this.playlist) this.playlist.replay();
  }

  /** Whether Replay has something to bring back. */
  get canReplay(): boolean {
    return !!this.playlist?.canReplay;
  }
  /**
   * @param  {number} trackId
   */
  replayTrack(trackId: number) {
    if (this.playlist) this.playlist.replay(trackId);
  }
  /**
   * @returns string
   */
  toString(): string {
    return "Roundware Mixer";
  }

  /**
   * Creates the SpeakerEngine if it doesn't exist yet.
   * Called from updateParams() so that speaker audio buffers begin
   * prefetching as soon as the listener's position is known — well
   * before the user presses play.
   */
  private initSpeakers() {
    if (this.speakerEngine) return;
    if (!this.mixParams.speakerConfig) return;
    if (!this._client.speakers()?.length) return;

    this.speakerEngine = new SpeakerEngine(
      this._client.speakers(),
      this.audioContext,
      this.mixParams.speakerConfig
    );
    this.recordSpeakersHeard(this.speakerEngine);
    console.info(`SpeakerEngine initialized (pre-play prefetch enabled)`);
  }

  /**
   * Speakers heard go into the session's listening history, like the
   * contributions heard (server docs/010): from when the engine starts
   * playing one to when it stops — exactly in classic mode, to the loop
   * point in looping mode, which reports its changes there.
   */
  private recordSpeakersHeard(engine: SpeakerEngine) {
    let heard = new Set<number>();
    const follow = (ids: (number | null)[]) => {
      const now = new Set(ids.filter((id): id is number => id != null));
      now.forEach((id) => {
        if (!heard.has(id)) this._client.events?.logSpeakerStart(id);
      });
      heard.forEach((id) => {
        if (!now.has(id)) this._client.events?.logSpeakerEnd(id);
      });
      heard = now;
    };
    engine.on("playingTracksUpdated", follow);
    engine.on("stop", () => follow([]));
  }

  /**
   * Builds the playlist instance if it doesn't exist yet.
   * Also ensures the SpeakerEngine exists (idempotent).
   */
  initContext() {
    if (!this.playlist) {
      if (!this.mixParams.listenerPoint)
        return console.error(
          `[mixer] listenerPoint was missing while initiating mixer!`
        );
      const listenerPoint = this.mixParams.listenerPoint;

      let selectTrackId: string | number | null =
        getPlatform().urlParam("rwfSelectTrackId");
      let audioTracks = this._client.audiotracks();

      if (selectTrackId) {
        selectTrackId = Number(selectTrackId);
        audioTracks = audioTracks.filter((t) => t.id === selectTrackId);
        console.info(`isolating track #${selectTrackId}`);
      }

      this.playlist = new Playlist({
        client: this._client,
        audioTracks,
        listenerPoint,
        assetPool: this.assetPool,
        audioContext: this.audioContext,
      });

      // Ensure SpeakerEngine exists (may already have been created
      // by updateParams during pre-play prefetching)
      this.initSpeakers();

      this.updateParams(this.mixParams);
      console.info(`Mixer Activated`);
    }
  }

  /**
   * @param  {boolean} true to play false to stop
   * @returns boolean
   */
  toggle(play?: boolean): boolean {
    if (typeof play == "boolean") {
      // do based on what asked..
      play ? this.play() : this.stop();
    } else {
      // automatically decide based on playing status
      this.playing ? this.stop() : this.play();
    }

    return this.playing;
  }

  async play() {
    this.initContext();
    if (this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }
    // console.log(`playing`);
    // consssole.log(this.audioContext.currentTime);
    if (this.playing === false) {
      this._client.events?.logEvent(`play_stream`);
    }
    this.playing = true;
    if (this.playlist) this.playlist.play();
    this.speakerEngine?.play();
  }

  stop() {
    this.initContext();
    if (this.playing === true) {
      this._client.events?.logEvent(`pause_stream`);
    }
    this.playing = false;
    if (this.playlist) this.playlist.pause();
    this.speakerEngine?.stop();
  }
}
