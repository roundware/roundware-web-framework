import { IAudioContext, IGainNode } from "standardized-audio-context";
import { AudioPanner } from "./audioPanner";
import { RoundwareEvents } from "./events";
import { AssetEnvelope } from "./mixer/AssetEnvelope";
import { TrackOptions } from "./mixer/TrackOptions";
import { Playlist } from "./playlist";
import { Roundware } from "./roundware";
import {
  DeadAirState,
  FadingInState,
  FadingOutState,
  LoadingState,
  makeInitialTrackState,
  PlayingState,
  ReplayFadeState,
} from "./TrackStates";
import { IMixParams } from "./types";
import { IDecoratedAsset } from "./types/asset";
import { IAudioTrackData } from "./types/audioTrack";
import { ITrackStates } from "./types/track-states";
import { getPlatform } from "./platform";
import {
  playlistTrackLog,
  silenceAudioBase64,
  timestamp,
} from "./utils";
/*
@see https://github.com/loafofpiecrust/roundware-ios-framework-v2/blob/client-mixing/RWFramework/RWFramework/Playlist/AudioTrack.swift

 Audiotracks data looks like this:

 [{
   "id": 8,
   "minvolume": 0.7,
   "maxvolume": 0.7,
   "minduration": 200.0,
   "maxduration": 250.0,
   "mindeadair": 1.0,
   "maxdeadair": 3.0,
   "minfadeintime": 2.0,
   "maxfadeintime": 4.0,
   "minfadeouttime": 0.3,
   "maxfadeouttime": 1.0,
   "minpanpos": 0.0,
   "maxpanpos": 0.0,
   "minpanduration": 10.0,
   "maxpanduration": 20.0,
   "repeatrecordings": false,
   "active": true,
   "start_with_silence": false,
   "banned_duration": 600,
   "tag_filters": [],
   "project_id": 9
 }]


 asset looks like:

 {
  alt_text_loc_ids: []
  audio_length_sec: 14.4
  created: "2019-03-13T20:09:34.237155"
  description: ""
  description_loc_ids: []
  end_time: 14.396
  envelope_ids: [6204]
  file: "https://prod.roundware.com/rwmedia/20190313-200933-43867.mp3"
  filename: "20190313-200933-43867.wav"
  id: 11511
  language_id: 1
  latitude: 42.4985662
  longitude: -71.2809467
  media_type: "audio"
  project_id: 27
  session_id: 43867
  shape: null
  start_time: 0
  submitted: true
  tag_ids: [290]
  updated: "2019-03-13T20:09:34.237155"
  user: null
  volume: 1
  weight: 50
  }

*/

//const LOGGABLE_AUDIO_ELEMENT_EVENTS = ['loadstart','playing','stalled','waiting']; // see https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement#Events
export const LOGGABLE_AUDIO_ELEMENT_EVENTS = [
  "pause",
  "play",
  "playing",
  "waiting",
  "stalled",
  "about",
  "canplay",
  "canplaythrough",
  "ended",
  "error",
  "loadeddata",
  "loadstart",
]; // see https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement#Events

export const LOGGABLE_HOWL_EVENTS = [
  "load",
  "loaderror",
  "playerror",
  "play",
  "end",
  "pause",
  "stop",
  "mute",
  "volume",
  "rate",
  "seek",
  "fade",
  "unlock",
];

const NEARLY_ZERO = 0.0001;
export class PlaylistAudiotrack {
  /**
   * id of audiotrack
   * @type {number}
   * @memberof PlaylistAudiotrack
   */
  trackId: number;

  timedAssetPriority: any;

  /**
   * @type {Playlist}
   * @memberof PlaylistAudiotrack
   */
  playlist: Playlist;
  playing: boolean;

  currentAsset: IDecoratedAsset | null;

  gainNode: IGainNode<IAudioContext>;

  trackOptions: TrackOptions;
  mixParams?: IMixParams;
  state?: ITrackStates;

  assetEnvelope?: AssetEnvelope;

  audioPanner: AudioPanner;
  audioData: IAudioTrackData;

  /**
   *
   * Logs asset events to roundware server
   * @type {RoundwareEvents}
   * @memberof PlaylistAudiotrack
   */
  listenEvents?: RoundwareEvents;
  soundId?: number;
  audioContext: IAudioContext;
  audioElement: HTMLAudioElement;
  played: boolean = false;
  pausedAssetId: number | null = null;
  isSafeToPlay = false;
  constructor({
    audioContext,

    audioData,
    playlist,
    client,
  }: {
    audioContext: IAudioContext;
    audioData: IAudioTrackData;
    playlist: Playlist;
    client: Roundware;
  }) {
    this.trackId = audioData.id;
    this.timedAssetPriority = audioData.timed_asset_priority;
    this.playlist = playlist;
    this.playing = false;

    this.listenEvents = client.events;
    this.currentAsset = null;
    this.audioData = audioData;

    const { element: audioElement, source: audioSrc } =
      getPlatform().createMediaElement(audioContext);
    audioElement.crossOrigin = "anonymous";
    audioElement.loop = false;
    audioElement.src = silenceAudioBase64;

    this.gainNode = audioContext.createGain();
    const panNode = audioContext.createStereoPanner();

    audioSrc
      .connect(panNode)
      .connect(this.gainNode)
      .connect(audioContext.destination);

    // LOGGABLE_AUDIO_ELEMENT_EVENTS.forEach((name) =>
    //   audioElement.addEventListener(name, () =>
    //     console.log(`\t[${this} audio ${name} event]`)
    //   )
    // );

    audioElement.addEventListener("error", () => this.onAudioError());
    audioElement.addEventListener("ended", () => this.onAudioEnded());

    const trackOptions = new TrackOptions(
      (param) => getPlatform().urlParam(param) as string,
      audioData
    );

    audioElement.addEventListener("playing", () => {
      if (!this.isSafeToPlay) return;
      if (this.playlist.playing === false) return this.pauseAudio();
      if (this.currentAsset) this.currentAsset.status = undefined;
      if (this.currentAsset) {
        this.listenEvents?.logAssetStart(this.currentAsset.id);
        this.playing = true;
        this.played = true;
        // Heard now: the app's "playing" follows the audio, not the choice
        // (playlist.currentlyPlayingAssets).
        this.playlist._client.triggerOnPlayAssets();
      }
    });

    audioElement.addEventListener("pause", () => {
      const wasPlaying = this.playing;
      this.playing = false;
      this.listenEvents?.logAssetEnd(this.currentAsset?.id!);
      // Ended, faded out or stopped: no longer heard.
      if (wasPlaying) this.playlist._client.triggerOnPlayAssets();
    });

    audioElement.addEventListener("end", () =>
      this.listenEvents?.logAssetEnd(this.currentAsset?.id!)
    );

    this.audioContext = audioContext;
    this.audioElement = audioElement;

    this.trackOptions = trackOptions;
    this.mixParams = {
      timedAssetPriority: audioData.timed_asset_priority,
      // Its own: the listener's tags come with updateParams.
      trackTagIds: (audioData.tag_filters ?? []).map(Number),
    };

    const { min_pan_pos, max_pan_pos, min_pan_duration, max_pan_duration } = audioData;
    this.audioPanner = new AudioPanner(
      min_pan_pos,
      max_pan_pos,
      min_pan_duration,
      max_pan_duration,
      panNode,
      audioContext
    );
    this.audioPanner.start();
    this.setInitialTrackState();

    const that = this;
    // try to play silence audio to avoid NotAllowedError on iOS
    getPlatform().whenAudioAllowed(this.audioElement, this.audioContext, () => {
      that.isSafeToPlay = true;
      console.log(`successfully ${that.audioData.id} ${that.isSafeToPlay}`);
    });
  }

  setInitialTrackState() {
    this.state = makeInitialTrackState(this, this.trackOptions);
  }

  onAudioError(evt?: any) {
    playlistTrackLog(`${this} audio error, skipping to next track`);
    this.setInitialTrackState();
  }

  onAudioEnded() {
    playlistTrackLog(`${this} audio ended event`);
  }

  play() {
    if (!this.state) return;
    this.state.play();
  }

  updateParams({ trackTagIds: _ignored, ...params }: IMixParams = {}) {
    // The track's own tags are set once, from its audiotrack.
    this.mixParams = { ...this.mixParams, ...params };
    if (this.state) this.state.updateParams(this.mixParams);
  }

  // Halts any scheduled gain changes and holds at current level
  // @see https://developer.mozilla.org/en-US/docs/Web/API/AudioParam/cancelAndHoldAtTime
  holdGain() {
    this.gainNode.gain.cancelAndHoldAtTime(0);
  }

  setZeroGain() {
    this.gainNode.gain.value = NEARLY_ZERO;
  }

  fadeIn(fadeInDurationSeconds: number): boolean {
    const currentAsset = this.currentAsset;
    if (!currentAsset || !currentAsset.volume) return false;

    const randomVolume = this.trackOptions.randomVolume;

    const finalVolume = randomVolume * currentAsset.volume;

    try {
      this.setZeroGain();
      this.rampGain(finalVolume || NEARLY_ZERO, fadeInDurationSeconds);
      return true;
    } catch (err) {
      playlistTrackLog(`${this} unable to fadeIn`);
      return false;
    }
  }

  /**
   * Schedules a Fade out and returns true if success
   *
   * @param {number} fadeOutDurationSeconds
   * @return {*}  {boolean}
   * @memberof PlaylistAudiotrack
   */
  fadeOut(fadeOutDurationSeconds: number): boolean {
    if (
      fadeOutDurationSeconds >
      this.currentAsset?.audio_length_sec! -
        this.audioElement.currentTime
    )
      fadeOutDurationSeconds =
        this.currentAsset?.audio_length_sec! -
        this.audioElement.currentTime;
    return this.rampGain(0, fadeOutDurationSeconds);
  }

  rampGain(finalVolume: number, durationSeconds: number) {
    console.log(
      `\t[ramping gain from ${
        this.gainNode.gain.value
      } to ${finalVolume.toFixed(2)} (${durationSeconds.toFixed(1)}s)]`
    );

    try {
      // From where the gain is now: a skip or a replay can come in the
      // middle of a fade, whose remaining ramp would otherwise still run.
      const now = this.gainNode.gain.value;
      this.gainNode.gain.cancelScheduledValues(this.audioContext.currentTime);
      this.gainNode.gain.setValueAtTime(
        now,
        this.audioContext.currentTime
      );
      this.gainNode.gain.exponentialRampToValueAtTime(
        finalVolume || NEARLY_ZERO,
        this.audioContext.currentTime + durationSeconds
      );
      return true;
    } catch (err) {
      console.warn(`Unable to ramp gain ${this}`, err);
      return false;
    }
  }

  /**
   *This will perform cleanup, get next asset to play and update/set the `src` property to current audio
   *
   * @return {*}  {(IAssetData | null)}
   * @memberof PlaylistAudiotrack
   */
  loadNextAsset(): IDecoratedAsset | null {
    this.countPlayed();
    const newAsset = this.playlist.next(this);
    return newAsset ? this.loadAsset(newAsset) : ((this.currentAsset = null), null);
  }

  /** The asset that was playing, counted as listened to if it was heard. */
  countPlayed() {
    const { currentAsset } = this;
    // if current asset was not played at all then don't increase playCount
    if (currentAsset && this.played) {
      // make sure its a number initialized to 0;
      if (typeof currentAsset.playCount !== "number")
        currentAsset.playCount = 0;

      // dont increment play count if asset was paused / as it isn't finished yey
      if (currentAsset.status != "paused") {
        currentAsset.playCount++;
      }
      currentAsset.lastListenTime = new Date().getTime();
      // Counted: a replay of it, which counts again, starts fresh.
      this.played = false;
    }
  }

  /**
   * Puts `asset` on this track: its file, its start, its envelope.
   * @param whole A replay: the whole recording from its start, even one
   *   that was paused part-way (fade-out when filtered).
   */
  loadAsset(newAsset: IDecoratedAsset, { whole = false }: { whole?: boolean } = {}): IDecoratedAsset | null {
    const { audioElement, trackOptions } = this;
    this.currentAsset = newAsset;
    const { file, start_time } = newAsset;
    playlistTrackLog(
      `#${this.trackId} ${whole ? "Replaying" : "Selected"} Asset: ${newAsset.id}, was paused: ${
        newAsset.status == "paused"
      }]`
    );
    if (whole) {
      newAsset.status = undefined;
      // Chosen by hand, not by the playlist: shown as this track's.
      this.playlist.trackMap.set(this, newAsset);
      this.playlist._client.triggerOnPlayAssets();
    }

    this.assetEnvelope = new AssetEnvelope(trackOptions, newAsset, { whole });
    if (typeof file !== "string") {
      return null;
    }

    audioElement.src = file;
    audioElement.addEventListener(
      "loadedmetadata",
      () => {
        if (newAsset.status === "resumed")
          audioElement.currentTime = newAsset.resume_time || start_time;
        else audioElement.currentTime = start_time;
      },
      { once: true }
    );
    this.played = false;
    return newAsset;
  }

  pause() {
    playlistTrackLog(`${timestamp} pausing ${this}`);
    if (!this.state) return;
    this.state.pause();
    this.pauseAudio();
  }

  async playAudio() {
    try {
      if (this.audioContext.state !== "running")
        await this.audioContext.resume();
      if (!this.audioElement.src) this.audioElement.src = silenceAudioBase64;

      await this.audioElement.play();
      console.log(`${this.audioData.id} works`);
    } catch (e) {
      console.error(`${this.audioData.id}`, e);
      this.setInitialTrackState();
      this.transition(this.state!);
    }
  }

  pauseAudio() {
    if (!this.audioElement.paused) this.audioElement.pause();
  }

  /**
   * Skip (the listener's button): what's playing fades out with the
   * track's own fade-out, then the next asset starts at once, with no dead
   * air. In dead air, the silence ends and the next asset starts. Waiting
   * for an asset, or loading one: nothing to skip.
   */
  skip(): void {
    const { state, trackOptions } = this;
    playlistTrackLog(`Skipping ${this} (${state})`);
    if (state instanceof FadingInState || state instanceof PlayingState) {
      const fadingOut = new FadingOutState(this, trackOptions, {
        assetEnvelope: state.assetEnvelope,
      });
      fadingOut.thenNext = true;
      this.transition(fadingOut);
    } else if (state instanceof FadingOutState) {
      // Already fading: it finishes, then the next asset, not dead air.
      state.thenNext = true;
    } else if (state instanceof DeadAirState || state instanceof ReplayFadeState) {
      this.transition(new LoadingState(this, trackOptions));
    }
  }

  /**
   * Replay (the listener's button): `asset` again, on this track, from its
   * start to its end with a normal fade-in, whatever this track is doing.
   * What's audible fades quickly first. Not subject to the repeat ban, and
   * a new listen (events, history).
   */
  replay(asset: IDecoratedAsset | null = this.currentAsset) {
    if (!asset) return;
    const { state, trackOptions } = this;
    playlistTrackLog(`Replaying asset #${asset.id} on ${this} (${state})`);
    const audible =
      !this.audioElement.paused &&
      (state instanceof FadingInState ||
        state instanceof PlayingState ||
        state instanceof FadingOutState);
    // Cut off before its fade-out, which would have logged its end
    // (FadingOutState.finish logs it when it's interrupted too).
    if (
      this.currentAsset &&
      (state instanceof FadingInState || state instanceof PlayingState)
    )
      this.listenEvents?.logAssetEnd(this.currentAsset.id);
    if (audible) {
      this.transition(new ReplayFadeState(this, trackOptions, { replayAsset: asset }));
    } else {
      this.pauseAudio();
      this.transition(new LoadingState(this, trackOptions, { replayAsset: asset }));
    }
  }

  transition(newState: ITrackStates) {
    const {
      state,
      playlist: { elapsedTimeMs },
    } = this;

    playlistTrackLog(
      `${timestamp} ${this}: '${state}' ➜  '${newState}' (${(
        elapsedTimeMs / 1000
      ).toFixed(1)}s elapsed)`
    );

    if (!this.state) return;
    this.state.finish();
    this.state = newState;
    if (this.playlist.playing) this.state.play();
  }

  toString() {
    return `Track #${this.trackId}`;
  }
}
