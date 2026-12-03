import { PlaylistAudiotrack } from "./playlistAudioTrack";
import { getPlatform } from "./platform";

import { IAudioTrackData } from "./types/audioTrack";
import { IMixParams, ITrackIdMap } from "./types";
import { IDecoratedAsset } from "./types/asset";
import { Roundware } from "./roundware";
import { AssetPool } from "./assetPool";
import { IAudioContext } from "standardized-audio-context";
import { Feature, Point } from "geojson";

export class Playlist {
  listenerPoint: Feature<Point>;
  playingTracks: {};
  assetPool: AssetPool;
  playing: boolean;
  listenTagIds: IMixParams[`listenTagIds`];
  /** Each Listen group's chosen tags, once the app sends them. */
  listenTagGroups?: IMixParams[`listenTagGroups`];
  _client: Roundware;
  _elapsedTimeMs: number;
  trackMap: Map<PlaylistAudiotrack, IDecoratedAsset | null>;
  trackIdMap: ITrackIdMap;
  playlistLastStartedAt: Date | undefined;
  /** The asset that most recently started, and its track: what Replay
   *  brings back. Set as an asset is first heard (LoadingState). */
  lastStarted?: { track: PlaylistAudiotrack; asset: IDecoratedAsset };

  constructor({
    client,
    audioTracks = [],
    listenerPoint,

    assetPool,
    audioContext,
    ...playlistTrackOptions
  }: {
    client: Roundware;
    audioTracks?: IAudioTrackData[];
    listenerPoint: Feature<Point>;

    assetPool: AssetPool;
    audioContext: IAudioContext;
  }) {
    this.listenerPoint = listenerPoint;
    this.playingTracks = {};
    this.assetPool = assetPool;
    this.playing = false;
    this.listenTagIds = [];
    this._client = client;

    let elapsedTimeMs = 0;
    const timerSecs = getPlatform().urlParam("rwfTimerSeconds");

    if (timerSecs) {
      const elapsedSecs = Number(timerSecs);
      elapsedTimeMs = elapsedSecs * 1000;
      console.log(`Setting playlist timer to ${elapsedSecs.toFixed(1)}s`);
    }

    this._elapsedTimeMs = elapsedTimeMs;
    const trackIdMap: ITrackIdMap = {};
    const trackMap: Map<PlaylistAudiotrack, IDecoratedAsset | null> = new Map();

    audioTracks.forEach((audioData: IAudioTrackData) => {
      const track = new PlaylistAudiotrack({
        audioContext,
        audioData,
        playlist: this,
        client: this._client,
      });

      trackIdMap[track.trackId] = track;
      trackMap.set(track, null);
    }, {});

    this.trackMap = trackMap;
    this.trackIdMap = trackIdMap;
  }

  get tracks(): PlaylistAudiotrack[] {
    return [...Array.from(this.trackMap.keys())];
  }

  get currentlyPlayingAssets(): IDecoratedAsset[] {
    return this.tracks
      .filter((t) => t.currentAsset && t.playing)
      .map((t) => t.currentAsset!);
  }

  updateParams({ listenerPoint, listenTagIds, listenTagGroups, ...params }: IMixParams) {
    if (listenerPoint) this.listenerPoint = listenerPoint;
    if (listenTagIds) {
      this.listenTagIds = listenTagIds.map((t) => Number(t));
    }
    if (listenTagGroups) {
      this.listenTagGroups = listenTagGroups.map((g) => g.map((t) => Number(t)));
    }

    this.tracks.forEach((t) =>
      t.updateParams({
        listenerPoint,
        listenTagIds,
        ...(listenTagGroups ? { listenTagGroups: this.listenTagGroups } : {}),
        ...params,
      })
    );
  }

  play() {
    this.tracks.forEach((t) => t.play());
    this.playlistLastStartedAt = new Date();
    this.playing = true;
  }

  /**
   * Skip: every track playing an asset fades it out and goes straight to
   * its next one; a track in dead air ends it. Or one track, by id.
   * Speakers aren't affected.
   */
  skip(trackId?: number) {
    if (trackId === undefined) {
      this.tracks.forEach((t) => t.skip());
      return;
    }
    const track = this.trackIdMap[Number(trackId)];
    if (track) track.skip();
  }

  /** Whether there's something for Replay: an asset has started. */
  get canReplay(): boolean {
    return !!this.lastStarted;
  }

  /**
   * Replay: the asset that most recently started, again on its own track,
   * whole, while the other tracks carry on. Or one track's own asset, by
   * track id.
   */
  replay(trackId?: number) {
    if (trackId === undefined) {
      if (this.lastStarted) this.lastStarted.track.replay(this.lastStarted.asset);
      return;
    }
    const track = this.trackIdMap[Number(trackId)];
    if (!track) return;
    const last = this.lastStarted?.track === track ? this.lastStarted.asset : null;
    track.replay(track.currentAsset ?? last);
  }

  pause() {
    this.tracks.forEach((t) => t.pause());

    if (this.playlistLastStartedAt) {
      this._elapsedTimeMs =
        this._elapsedTimeMs +
        Number(new Date().getTime() - this.playlistLastStartedAt.getTime());
      delete this.playlistLastStartedAt;
    }

    this.playing = false;
  }

  get elapsedTimeMs() {
    const now = new Date().getTime();
    const lastStartedAt = this.playlistLastStartedAt
      ? this.playlistLastStartedAt.getTime()
      : now;
    const elapsedSinceLastStartMs = now - lastStartedAt;

    return this._elapsedTimeMs + elapsedSinceLastStartMs;
  }

  /** Whether the asset a track is playing would still be chosen now. */
  stillWanted(track: PlaylistAudiotrack, asset: IDecoratedAsset): boolean {
    return this.assetPool.stillWanted(track, asset, {
      elapsedSeconds: this.elapsedTimeMs / 1000,
      listenerPoint: this.listenerPoint,
      listenTagIds: this.listenTagIds,
      listenTagGroups: this.listenTagGroups,
    });
  }

  next(forTrack: PlaylistAudiotrack) {
    const {
      assetPool,
      currentlyPlayingAssets: filterOutAssets,
      elapsedTimeMs,
      listenTagIds,
      listenTagGroups,
    } = this;
    const elapsedSeconds = elapsedTimeMs / 1000;

    const nextAsset = assetPool.nextForTrack(forTrack, {
      filterOutAssets,
      elapsedSeconds,
      listenerPoint: this.listenerPoint,
      listenTagIds,
      listenTagGroups,
    });

    this.trackMap.set(forTrack, nextAsset || null);
    this._client.triggerOnPlayAssets();

    return nextAsset;
  }
}
