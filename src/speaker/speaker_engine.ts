import pointToPolygonDistance from "@turf/point-to-polygon-distance";
import { sample } from "lodash";
import {
  IAudioBuffer,
  IAudioContext,
  IConvolverNode,
  IDelayNode,
  IGainNode,
} from "standardized-audio-context";
import { EventEmitter } from "../event_emitter";
import { EffectsConfig, IMixParams, SpeakerConfig } from "../types/index";
import { ISpeakerData } from "../types/speaker";
import { FADE_IN_DURATION_SECONDS, isNearlyZero } from "../utils";
import { BufferEffectsProcessor } from "./buffer_effects_processor";
import { ClassicSpeakers } from "./classic_speakers";
import { MasterEffects } from "./master_effects";
import { SpeakerTrack } from "./speaker_track";
import { LoadingStrategy, PlayingMode, SpeakerUtils } from "./speaker_utils";

const DEBUG_SPEAKER_DISPLAY = false;
const DEBUG_LOOP_SYNC = true; // Enable detailed loop sync debugging
const SYNC_DEBUG_PREFIX = "[SYNC_DEBUG]"; // Consistent prefix for all sync debugging

// Expose debug flag globally for SpeakerTrack access
if (typeof window !== "undefined") {
  (window as any).DEBUG_LOOP_SYNC = DEBUG_LOOP_SYNC;

  // Add method to toggle debug mode
  (window as any).toggleLoopSyncDebug = (enabled?: boolean) => {
    const currentValue = (window as any).DEBUG_LOOP_SYNC;
    const newValue = enabled !== undefined ? enabled : !currentValue;
    (window as any).DEBUG_LOOP_SYNC = newValue;
    console.log(
      `${SYNC_DEBUG_PREFIX} Loop sync debugging ${
        newValue ? "enabled" : "disabled"
      }`
    );
    return newValue;
  };

  // Add method to test debug output
  (window as any).testSyncDebug = () => {
    console.log(`${SYNC_DEBUG_PREFIX} TEST: Debug output is working!`);
    return true;
  };
}

export class SpeakerEngine extends EventEmitter<{
  init: () => void;
  play: () => void;
  stop: () => void;
  updateParams: (params: IMixParams) => void;
  baseTrackStarted: () => void;
  loopPointReached: () => void;
  playingTracksUpdated: (playingTracks: (number | null)[]) => void;
  speakersNear: (speakers: { [key: number]: number }) => void;
  baseTrackChanged: () => void;
  skippingLoopPointUpdate: () => void;
  skippingSlot: () => void;
  replacingWithNone: (track: number | null) => void;
  stoppingInFuture: (remainingTime: number) => void;
  newSpeaker: (newSpeaker: SpeakerTrack) => void;
  speakersAvailable: (speakers: number[]) => void;
  repeatingTrack: (track: {
    trackId: number;
    exceededDuration: number;
    newTimes: number;
  }) => void;
  fadingOutLoop: (track: number) => void;
  variantChanged: (speakerId: number, newUri: string) => void;
}> {
  mixParams: IMixParams = {};
  speakers: SpeakerTrack[] = [];
  audioContext: IAudioContext;
  playingTracks: (number | null)[] = [];

  // Track speakers that are currently fading out due to being out of range
  private fadingOutSpeakers: Set<number> = new Set();

  // Track consecutive low volume readings to prevent premature fade-outs
  private lowVolumeCounts: Map<number, number> = new Map();

  private debugStatusElement: HTMLElement | null = null;
  private debugInterval: NodeJS.Timeout | null = null;
  private timingCheckInterval: NodeJS.Timeout | null = null;
  private lastTimingCheck: number = 0;
  private driftHistory: number[] = [];
  private maxDriftHistory = 10;

  group: Map<number, number | null> = new Map();

  // The effects bus every speaker plays through (delay, reverb, wet/dry).
  // Updated live when the effects config changes (see updateParams).
  private masterEffects: MasterEffects;
  private lastEffectsJson = "";

  // Every speaker in earshot at once, as in v2 (classic_speakers.ts): the
  // player for any mode without basePlusMaxNRandom.
  private classic: ClassicSpeakers;
  private wasClassic = false;

  // Variant preprocessing for reduced loop point drift
  private variantPreprocessingTimers: Map<number, NodeJS.Timeout> = new Map();
  private preprocessedVariantBuffers: Map<number, IAudioBuffer> = new Map();
  private readonly VARIANT_PREPROCESSING_TIME = 0.05; // 50ms before loop point
  private readonly MICRO_FADE_DURATION = 0.05; // 50ms micro-fade

  constructor(
    speakersData: ISpeakerData[],
    audioContext: IAudioContext,
    config: SpeakerConfig
  ) {
    super();
    this.audioContext = audioContext;

    this.masterEffects = new MasterEffects(
      this.audioContext,
      this.audioContext.destination,
      config.effects
    );
    this.lastEffectsJson = JSON.stringify(config.effects ?? {});

    this.classic = new ClassicSpeakers(
      this.audioContext,
      [this.masterEffects.dryInput, this.masterEffects.sendInput],
      (ids) => {
        this.playingTracks = ids;
        this.emit("playingTracksUpdated", ids);
      }
    );

    if (DEBUG_SPEAKER_DISPLAY) {
      this.createDebugStatusDisplay();
    }
    this.speakers = speakersData.map(
      (data) =>
        new SpeakerTrack({
          data,
          audioContext,
          config,
          groupId: SpeakerUtils.getRootForSpeaker(data, speakersData),
          masterMixerNode: this.masterEffects.dryInput,
          masterEffectsSendNode: this.masterEffects.sendInput,
        } as any)
    );

    this.emit("init");

    // Log that SpeakerEngine is initialized with debug info
    if (DEBUG_LOOP_SYNC) {
      console.log(
        `${SYNC_DEBUG_PREFIX} INIT: SpeakerEngine initialized with ${this.speakers.length} speakers`
      );
    }

    // prefetch all speakers
    if (this.loadingStrategy === LoadingStrategy.PREFETCH) {
      this.speakers.forEach((speaker) => {
        speaker.loadBuffer();
      });
    }

    const groups = new Map<number, Set<number>>();
    // log the groups;
    this.speakers.forEach((speaker) => {
      if (groups.has(speaker.groupId)) {
        groups.get(speaker.groupId)?.add(speaker.data.id);
      } else {
        groups.set(speaker.groupId, new Set([speaker.data.id]));
      }
    });

    console.debug(`Groups:`, Array.from(groups.entries()));

    // set the start times;
    groups.forEach((speakers, groupId) => {
      this.group.set(groupId, null);
    });
  }

  /**
   * Get the master mixer node that speakers should connect to
   */
  getMasterMixerNode(): IGainNode<IAudioContext> {
    return this.masterEffects.dryInput;
  }

  /**
   * Get the effects send node for speakers to connect to
   */
  getMasterEffectsSendNode(): IGainNode<IAudioContext> {
    return this.masterEffects.sendInput;
  }

  /**
   * Get the master delay node for speakers that need delay effects
   */
  getMasterDelayNode(): IDelayNode<IAudioContext> | null {
    return this.masterEffects.delayNode;
  }

  /**
   * Get the master reverb node for speakers that need reverb effects
   */
  getMasterReverbNode(): IConvolverNode<IAudioContext> | null {
    return this.masterEffects.reverbNode;
  }

  /**
   * Update wet/dry ratio for reverb effect
   */
  updateWetDryRatio(wetDryRatio: number) {
    this.masterEffects.setWetDry(wetDryRatio);
  }

  /** Apply a new effects configuration to the running bus. */
  updateEffects(effects: EffectsConfig | undefined) {
    this.masterEffects.update(effects ?? {});
    this.lastEffectsJson = JSON.stringify(effects ?? {});
  }

  private createDebugStatusDisplay() {
    // Only create if we're in a browser environment
    if (typeof document === "undefined") return;

    // Remove existing display if any
    const existing = document.getElementById("roundware-debug-status");
    if (existing) existing.remove();

    this.debugStatusElement = document.createElement("div");
    this.debugStatusElement.id = "roundware-debug-status";
    this.debugStatusElement.style.cssText = `
      position: fixed;
      top: 5px;
      left: 5px;
      width: 80%;
      background: rgba(0,0,0,0.9);
      color: white;
      padding: 8px;
      border-radius: 3px;
      font-family: monospace;
      font-size: 10px;
      line-height: 1.2;
      z-index: 9999;
      word-wrap: break-word;
      overflow-wrap: break-word;
    `;
    document.body.appendChild(this.debugStatusElement);

    // Update status every second
    this.debugInterval = setInterval(() => {
      this.updateDebugStatus();
    }, 1000);
  }

  private updateDebugStatus() {
    if (!this.debugStatusElement) return;

    try {
      const ctx = this.audioContext;
      const baseTrackId = this.currentBaseTrackId;
      const baseTrack = baseTrackId
        ? this.getSpeakerTrackById(baseTrackId)
        : null;
      const bufferSourcePlaying = baseTrack?.bufferSourcePlaying || false;
      const currentBaseVolume =
        (baseTrack as any)?.gainNode?.gain?.value ?? null;

      this.debugStatusElement.innerHTML = `
        <div><strong>Roundware Debug v5</strong></div>
        <div>Audio: ${ctx.state}</div>
        <div>Time: ${ctx.currentTime.toFixed(1)}s</div>
        <div>Playing: ${this.playing}</div>
        <div>Base: ${baseTrackId || "none"}</div>
        <div>Buffer: ${bufferSourcePlaying ? "yes" : "no"}</div>
        <div>BaseVol: ${
          currentBaseVolume !== null
            ? Number(currentBaseVolume).toFixed(2)
            : "n/a"
        }</div>
        <div>Tracks: ${
          this.playingTracks.filter((t) => t !== null).length
        }</div>
        <div>Speakers: ${this.speakers.length}</div>
      `;
    } catch (e) {
      this.debugStatusElement.innerHTML = `<div>Error: ${e.message}</div>`;
    }
  }

  playing = false;
  public async play(): Promise<void> {
    this.playing = true;

    if (DEBUG_LOOP_SYNC) {
      console.log(
        `${SYNC_DEBUG_PREFIX} PLAY: Starting playback with ${this.speakers.length} speakers`
      );
    }

    if (this.isClassic) {
      this.classic.play(
        this.speakers,
        this.mixParams.listenerPoint ? this.listenerPoint : null,
        this.speakerConfig
      );
    } else if (this.loadingStrategy === LoadingStrategy.PREFETCH) {
      // prefech requires all speakers to be loaded
      if (!this.speakers.every((speaker) => speaker.buffer))
        throw new Error(
          `Prefetch strategy requires all speakers to be loaded before playing`
        );
    } else if (this.loadingStrategy === LoadingStrategy.PROGRESSIVE) {
      if (this.mode.maxRandom > 0) {
        this.onLocationUpdateProgressiveBasePlusMaxNRandom();
      }
    }

    this.emit("play");

    // Start timing check for debugging
    if (DEBUG_LOOP_SYNC) {
      this.startTimingCheck();
    }
  }

  public async stop(): Promise<void> {
    this.classic.stop();
    this.speakers.forEach((track) => {
      // cancel all loops and future processing
      track?.clearListeners("trackFinished");
      track?.clearListeners("trackAborted");
      if (track.bufferSourcePlaying) {
        track.abortBufferSource();
      }
      // Clear variant preprocessing timers
      this.clearVariantPreprocessingTimer(track.data.id);
    });
    this.playing = false;
    this.playingTracks = [];
    this.cleanupDebugDisplay();
    this.stopTimingCheck();
    this.emit("stop");
  }

  private cleanupDebugDisplay() {
    if (this.debugInterval) {
      clearInterval(this.debugInterval);
      this.debugInterval = null;
    }
    if (this.debugStatusElement) {
      this.debugStatusElement.remove();
      this.debugStatusElement = null;
    }
  }

  updateParams(params: IMixParams) {
    this.mixParams = params;

    // Effects used to be fixed at construction; follow them now.
    const effectsJson = JSON.stringify(params.speakerConfig?.effects ?? {});
    if (params.speakerConfig && effectsJson !== this.lastEffectsJson) {
      this.updateEffects(params.speakerConfig.effects);
    }

    // The app starts with its built-in (looping) settings and gets the
    // project's when listening starts, so the mode can change here.
    if (this.isClassic !== this.wasClassic) this.switchPlayer();
    if (this.isClassic) {
      if (this.mixParams.listenerPoint) {
        this.classic.update(this.speakers, this.listenerPoint, this.speakerConfig);
      }
      return;
    }

    if (this.loadingStrategy === LoadingStrategy.PROGRESSIVE) {
      const newSpeakers: {
        [key: number]: number;
      }[] = [];
      // How near before a speaker's loop is loaded: within this many
      // meters of its shape, the outer edge of where it's heard (it fades
      // in inside the shape, from that edge to its attenuation border).
      // Turf measures in kilometers unless told, so the default of 5 was
      // 5 km — every speaker of a project decoded at once (2026-10-19).
      const minDistanceToLoad =
        this.mixParams.speakerConfig?.prefetchDistanceMeters || 0;

      this.speakers.forEach((speaker) => {
        // One speaker's malformed shape must not stop the others (or the
        // app: this runs on the first location update). Turf throws on
        // degenerate geometry — v2 shapes with a repeated closing point did.
        let distance = Infinity;
        try {
          // A global speaker is heard everywhere: always loaded.
          distance = speaker.isGlobal
            ? 0
            : pointToPolygonDistance(this.listenerPoint, speaker.data.shape!, {
                units: "meters",
              });
        } catch (e) {
          speaker.warnGeometryOnce("distance to its shape", e);
        }

        if (distance < minDistanceToLoad) {
          // this.emit("speakerNear", {});
          newSpeakers.push({
            [speaker.data.id]: distance,
          });
          speaker.loadBuffer();
        } else {
          speaker.unload();
        }
      });

      this.emit(
        "speakersNear",
        newSpeakers.reduce((acc, curr) => ({ ...acc, ...curr }), {})
      );

      if (this.mode.maxRandom > 0 && this.playing) {
        this.onLocationUpdateProgressiveBasePlusMaxNRandom();
      }
    }
  }

  onLocationUpdateProgressiveBasePlusMaxNRandom() {
    // find speakers to play;
    if (this.mode.maxRandom > 0) {
      this.calculateVolumesByLocation();

      const previousBaseTrack = this.currentBaseTrackId;
      const baseTrack = this.latestBaseTrack;

      this.playingTracks[0] = baseTrack?.data.id || null;
      this.emit(
        "playingTracksUpdated",
        this.playingTracks.map((t) => t ?? null)
      );
      if (previousBaseTrack != baseTrack?.data.id) {
        this.emit("baseTrackChanged");

        if (baseTrack) {
          // new base track selected
          if (!baseTrack?.buffer) {
            baseTrack?.loadBuffer();
            // attach a one-time loaded listener to avoid duplicate callbacks across frequent updates
            const onLoaded = () => {
              try {
                baseTrack?.off("loaded", onLoaded);
              } catch {}
              // Classic announces its streams as "loaded" too.
              if (!this.isClassic) this.playAsBaseTrack(baseTrack, false);
            };
            baseTrack?.on("loaded", onLoaded);
          } else {
            this.playAsBaseTrack(baseTrack, false);
          }
        }
        // rest stop playing for now;
        this.speakers.forEach((track) => {
          if (baseTrack && track.data.id === baseTrack?.data.id) return;
          this.clearEndListeners(track);
          if (track.bufferSourcePlaying) track.fadeOutAndStopBufferSource();
        });
      } else {
        // base track not changed;
        // just update by location based volume!;
        this.playingTracks.forEach((track) => {
          if (!track) return;
          const speaker = this.getSpeakerTrackById(track);
          if (!speaker) return;
          speaker.calculatedVolume = speaker.volumeByLocation(
            this.listenerPoint
          );
          speaker.fadeBufferSourceToVolume(speaker.calculatedVolume);
        });
      }
    }
  }

  playAsBaseTrack(track: SpeakerTrack, isContinued: boolean) {
    if (!isContinued) this.clearEndListeners(track); // previous listeners

    // too late to play (for ex. loading took time)
    if (!this.playing || this.currentBaseTrackId != track.data.id) {
      if (track.bufferSourcePlaying) track.fadeOutAndStopBufferSource();
      return;
    }

    if (!track.buffer) {
      throw new Error("Base track buffer not found");
    }

    const currentTime = this.audioContext.currentTime;
    const groupStartTime = this.group.get(track.groupId) ?? currentTime;

    const timeUntilNextLoop = SpeakerUtils.timeUntilClosestLoopPoint({
      currentTime,
      startTime: groupStartTime,
      duration: track.buffer.duration,
    });

    let offset = track.buffer.duration - timeUntilNextLoop;

    if (DEBUG_LOOP_SYNC) {
      console.log(
        `${SYNC_DEBUG_PREFIX} PLAY_BASE_TRACK: Speaker ${
          track.data.id
        }, continued: ${isContinued}, currentTime: ${currentTime.toFixed(
          6
        )}s, groupStart: ${groupStartTime.toFixed(
          6
        )}s, duration: ${track.buffer.duration.toFixed(
          6
        )}s, timeUntilNext: ${timeUntilNextLoop.toFixed(6)}s, offset: ${(
          offset * 1000
        ).toFixed(2)}ms`
      );
    }

    if (isNearlyZero(offset, 0.015)) {
      offset = 0;
      if (this.group.get(track.groupId) === null) {
        this.group.set(track.groupId, currentTime);
      }
    } else {
      // Check if offset is too large (more than half a loop duration)
      const maxAcceptableOffset = track.buffer.duration * 0.5;
      if (Math.abs(offset) > maxAcceptableOffset) {
        if (DEBUG_LOOP_SYNC) {
          console.log(
            `${SYNC_DEBUG_PREFIX} SYNC_RESET: Large offset detected ${(
              offset * 1000
            ).toFixed(2)}ms, resetting group start time`
          );
        }
        // Reset group start time to get back in sync
        this.group.set(track.groupId, currentTime);
        offset = 0;
      }
    }

    // playing the base track
    track.playWithConfig({
      duration: track.buffer.duration,
      offset,
      fadeInDuration: isContinued ? 0 : FADE_IN_DURATION_SECONDS,
      times: 1,
      pan: 0,
      isNewSpeaker: false, // Base track is not a new speaker
    });
    if (!isContinued) {
      track.on("trackFinished", this.onLoopPointBound);
    }
    this.emit("baseTrackStarted");
  }
  private onLoopPointBound = this.onLoopPoint.bind(this);
  onLoopPoint() {
    if (!this.playing) return;

    const loopPointTime = this.audioContext.currentTime;

    if (DEBUG_LOOP_SYNC) {
      console.log(
        `${SYNC_DEBUG_PREFIX} LOOP_POINT: Starting loop point processing at ${loopPointTime.toFixed(
          6
        )}s`
      );

      // Log group timing information
      this.group.forEach((startTime, groupId) => {
        if (startTime !== null) {
          const timeSinceStart = loopPointTime - startTime;
          const baseTrackId = this.playingTracks[0];
          const baseTrack = baseTrackId
            ? this.getSpeakerTrackById(baseTrackId)
            : null;
          const baseDuration = baseTrack?.buffer?.duration;

          if (baseDuration) {
            const expectedLoopPoint =
              Math.floor(timeSinceStart / baseDuration) * baseDuration;
            const actualOffset = timeSinceStart - expectedLoopPoint;
            console.log(
              `${SYNC_DEBUG_PREFIX} GROUP_${groupId}: Start=${startTime.toFixed(
                6
              )}s, TimeSinceStart=${timeSinceStart.toFixed(
                6
              )}s, ExpectedLoop=${expectedLoopPoint.toFixed(6)}s, Offset=${(
                actualOffset * 1000
              ).toFixed(2)}ms`
            );
          }
        }
      });
    }

    // PRIORITY: Process variant switching IMMEDIATELY to minimize delay
    this.playingTracks.forEach((track) => {
      const speaker = track ? this.getSpeakerTrackById(track) : null;
      if (!speaker) return;

      // Check for variant switching on all tracks
      const previousLoopCount = speaker.getVariantLoopCount();
      const previousVariantUri = speaker.getCurrentUri();
      speaker.incrementVariantLoopCount();

      if (DEBUG_LOOP_SYNC) {
        console.log(
          `${SYNC_DEBUG_PREFIX} VARIANT_CHECK: Speaker ${
            speaker.data.id
          } loop count: ${previousLoopCount} -> ${speaker.getVariantLoopCount()}, target: ${speaker.getVariantLoopTarget()}, current: ${previousVariantUri}`
        );
      }

      if (speaker.shouldSwitchVariant()) {
        const newVariantUri = speaker.selectNextVariant();

        if (DEBUG_LOOP_SYNC) {
          console.log(
            `${SYNC_DEBUG_PREFIX} VARIANT_SWITCH: Speaker ${
              speaker.data.id
            } switching from ${previousVariantUri} to ${newVariantUri} at ${loopPointTime.toFixed(
              6
            )}s`
          );
        }

        this.emit("variantChanged", speaker.data.id, newVariantUri);

        // Synchronous variant switching - no preprocessing delays
        if (speaker.bufferSourcePlaying) {
          this.switchVariantSynchronously(speaker, newVariantUri);
        }
      }
    });

    this.calculateVolumesByLocation();

    const latestBaseTrack = this.latestBaseTrack;
    const currentBaseTrackId = this.currentBaseTrackId;

    if (this.latestBaseTrack?.data.id != this.currentBaseTrackId) {
      if (DEBUG_LOOP_SYNC) {
        console.log(
          `${SYNC_DEBUG_PREFIX} BASE_TRACK_CHANGE: Switching from ${currentBaseTrackId} to ${
            latestBaseTrack?.data.id
          } at ${loopPointTime.toFixed(6)}s`
        );
      }

      if (currentBaseTrackId) {
        const currentBaseTrack = this.getSpeakerTrackById(currentBaseTrackId);
        currentBaseTrack.clearListeners("trackFinished");
        currentBaseTrack.clearListeners("trackAborted");
        if (currentBaseTrack.bufferSourcePlaying)
          currentBaseTrack.fadeOutAndStopBufferSource();
      }
      if (latestBaseTrack) this.playAsBaseTrack(latestBaseTrack, false);
      this.playingTracks = [latestBaseTrack?.data.id || null];
    } else if (currentBaseTrackId) {
      // continue with current base track;
      if (DEBUG_LOOP_SYNC) {
        console.log(
          `${SYNC_DEBUG_PREFIX} BASE_TRACK_CONTINUE: Continuing base track ${currentBaseTrackId} at ${loopPointTime.toFixed(
            6
          )}s`
        );
      }
      const currentBaseTrack = this.getSpeakerTrackById(currentBaseTrackId);
      this.playAsBaseTrack(currentBaseTrack, true);
    }

    this.updateNonBaseTracks();

    // Apply volume updates to all playing tracks
    this.playingTracks.forEach((track) => {
      const speaker = track ? this.getSpeakerTrackById(track) : null;
      if (!speaker) return;
      speaker?.fadeBufferSourceToVolume(speaker.calculatedVolume);
    });

    this.speakers.forEach((speaker) => {
      if (this.playingTracks.some((t) => t === speaker.data.id)) return;
      this.clearEndListeners(speaker);
      if (speaker.volumeByLocation(this.listenerPoint) < speaker.minVolume) {
        if (speaker.bufferSourcePlaying) speaker.fadeOutAndStopBufferSource();
      }
    });

    this.emit("loopPointReached");
    this.emit(
      "playingTracksUpdated",
      this.playingTracks.map((t) => t ?? null)
    );
  }

  clearEndListeners(track: SpeakerTrack) {
    track.clearListeners("trackAborted");
    track.clearListeners("trackFinished");
  }

  updateNonBaseTracks() {
    // First, ensure all available always-on speakers are playing
    this.ensureAlwaysOnSpeakersArePlaying();

    // loopPointUpdateProbability; should ignore this call?
    // `??`, not `||`: 0 is a real setting ("never update at loop points"),
    // and `|| 1` silently turned it into "always".
    const loopPointUpdateProbability =
      this.mixParams.speakerConfig?.loopPointUpdateProbability ?? 1;

    // return if should not update
    if (
      !SpeakerUtils.shouldDoSomethingWithProbability(
        loopPointUpdateProbability,
        "loop point update"
      )
    ) {
      this.emit("skippingLoopPointUpdate");

      const baseTrackId = this.playingTracks[0];
      const baseTrack = baseTrackId
        ? this.getSpeakerTrackById(baseTrackId)
        : null;
      const baseTrackDuration = baseTrack?.buffer?.duration;
      if (typeof baseTrackDuration === "number") {
        // repeat all the tracks;
        this.playingTracks.forEach((track) => {
          if (track === null) return;
          if (track === baseTrackId) return;
          const speaker = this.getSpeakerTrackById(track);
          this.repeatLoopOnLoopPoint(speaker);
        });
      }

      return;
    }

    // Get all available speakers (not just unplayed ones)
    const allAvailableSpeakers = this.speakers
      .filter((speaker) => {
        return (
          speaker.calculatedVolume > speaker.minVolume &&
          !this.isAlwaysOnSpeaker(speaker.data.id) // exclude always-on speakers
        );
      })
      .map((s) => s.data.id);

    // Get speakers that are not currently playing (for new selections)
    const unplayedAvailableSpeakers = allAvailableSpeakers.filter(
      (id) => !this.playingTracks.includes(id)
    );

    for (let i = 1; i < this.mode.maxRandom; i++) {
      const speakerId = this.playingTracks[i];
      const speaker = speakerId ? this.getSpeakerTrackById(speakerId) : null;

      // Skip probabilistic logic for always-on speakers - they should always play when available
      if (speaker && this.isAlwaysOnSpeaker(speaker.data.id)) {
        // Check if always-on speaker is still in range
        if (speaker.calculatedVolume > speaker.minVolume) {
          // Just repeat the loop for always-on speakers that are still in range
          this.repeatLoopOnLoopPoint(speaker);
        } else {
          // Always-on speaker is out of range - start graceful fade-out
          if (!this.fadingOutSpeakers.has(speaker.data.id)) {
            if (DEBUG_LOOP_SYNC) {
              console.log(
                `${SYNC_DEBUG_PREFIX} SPEAKER_OUT_OF_RANGE: Always-on speaker ${
                  speaker.data.id
                } is out of range (volume: ${speaker.calculatedVolume.toFixed(
                  3
                )}, min: ${speaker.minVolume.toFixed(
                  3
                )}) - starting graceful fade-out`
              );
            }
            this.startGracefulFadeOut(speaker, i);
          }
        }
        continue;
      }

      // Check if we should rotate this specific speaker
      const speakerRotationProbability =
        this.mixParams.speakerConfig?.speakerRotationProbability || 0;
      const shouldRotate = SpeakerUtils.shouldDoSomethingWithProbability(
        speakerRotationProbability,
        "rotate speaker"
      );

      // Check if current speaker is still available
      // Always-on speakers should only be considered available if they're actually in range
      const isCurrentSpeakerStillAvailable =
        speaker && speaker.calculatedVolume > speaker.minVolume;

      // Debug logging for speaker availability
      if (speaker && DEBUG_LOOP_SYNC) {
        console.log(
          `${SYNC_DEBUG_PREFIX} SPEAKER_AVAILABILITY: Speaker ${
            speaker.data.id
          } - volume: ${speaker.calculatedVolume.toFixed(
            3
          )}, min: ${speaker.minVolume.toFixed(
            3
          )}, available: ${isCurrentSpeakerStillAvailable}, shouldRotate: ${shouldRotate}`
        );
      }

      if (isCurrentSpeakerStillAvailable && !shouldRotate) {
        // Current speaker is still available and we're not rotating - just update its loop configuration
        // This prevents ping-pong effect while allowing fractional/random updates
        const lengths = this.mixParams.speakerConfig?.loopFractions ?? [1];
        const randomLength = sample(lengths);
        if (!randomLength) throw new Error(`Random length not found`);

        if (!this.playingTracks[0]) {
          throw new Error(`Base track not found`);
        }

        const baseTrack = this.getSpeakerTrackById(this.playingTracks[0]);
        if (!baseTrack?.buffer) throw new Error(`Base track buffer not found`);

        const baseTrackDuration = baseTrack.buffer.duration;
        const isReverse = randomLength < 0;
        const duration = baseTrackDuration * Math.abs(randomLength);
        const panPosition =
          this.mixParams.speakerConfig?.effects?.pan?.[i - 1] ?? 0;

        // Update the speaker with new loop configuration
        const calculatedTimes = Math.ceil(baseTrackDuration / duration);

        if (DEBUG_LOOP_SYNC) {
          console.log(
            `${SYNC_DEBUG_PREFIX} LOOP_CONFIG: Speaker ${
              speaker.data.id
            } - randomLength=${randomLength}, duration=${duration.toFixed(
              3
            )}s, baseDuration=${baseTrackDuration.toFixed(
              3
            )}s, times=${calculatedTimes}, isReverse=${isReverse}`
          );
        }

        speaker.playWithConfig({
          duration,
          offset: 0,
          times: calculatedTimes,
          fadeInDuration: 0, // No fade since it's continuing
          pan: panPosition,
          isReverse,
          isNewSpeaker: false, // This is a continuation, not a new speaker
        });
        continue;
      }

      // Current speaker is no longer available, doesn't exist, or we're rotating it - need to replace
      const slotConsiderationProbability =
        this.mixParams.speakerConfig?.slotConsiderationProbability ?? 1;

      // return if should not update
      if (
        !SpeakerUtils.shouldDoSomethingWithProbability(
          slotConsiderationProbability,
          "slot consideration"
        )
      ) {
        this.emit("skippingSlot");

        // repeat the loop if speaker exists
        if (speaker) this.repeatLoopOnLoopPoint(speaker);

        continue;
      }

      // should replace with none?
      const replaceWithNoneProbability =
        this.mixParams.speakerConfig?.replaceWithNoneProbability || 0;

      if (
        SpeakerUtils.shouldDoSomethingWithProbability(
          replaceWithNoneProbability,
          "replace with none"
        )
      ) {
        this.emit("replacingWithNone", speaker?.data.id ?? null);
        // replace with none
        this.playingTracks[i] = null;

        // fade out!
        if (speaker) this.fadeOutLoopFromLoopPoint(speaker);

        continue;
      }

      // replace with new speaker - but only if there are unplayed speakers available
      if (unplayedAvailableSpeakers.length === 0) {
        // No unplayed speakers available - keep current speaker if it's still available
        if (speaker && speaker.calculatedVolume > speaker.minVolume) {
          this.repeatLoopOnLoopPoint(speaker);
        } else {
          // Current speaker is out of range and no replacements available - fade out gracefully
          if (speaker) {
            this.fadeOutLoopFromLoopPoint(speaker);
          }
          this.playingTracks[i] = null;
        }
        continue;
      }

      // Prioritize newly submitted speakers if enabled
      let newSpeakerId: number;
      const prioritizeNewlySubmitted =
        this.mixParams.speakerConfig?.prioritizeNewlySubmitted ?? true;

      if (prioritizeNewlySubmitted && unplayedAvailableSpeakers.length > 0) {
        const priorityDurationMs =
          this.mixParams.speakerConfig?.newlySubmittedPriorityDurationMs ??
          30000; // 30 seconds default
        const now = Date.now();
        const priorityThreshold = now - priorityDurationMs;

        // Find newly submitted speakers (within priority window)
        const newlySubmittedSpeakers = unplayedAvailableSpeakers.filter(
          (speakerId) => {
            const speaker = this.speakers.find((s) => s.data.id === speakerId);
            if (!speaker) return false;
            const created = new Date(speaker.data.created_at || 0).getTime();
            return created > priorityThreshold;
          }
        );

        // If there are newly submitted speakers, prioritize them
        if (newlySubmittedSpeakers.length > 0) {
          newSpeakerId = sample(newlySubmittedSpeakers);
        } else {
          // Fall back to random selection from all available speakers
          newSpeakerId = sample(unplayedAvailableSpeakers);
        }
      } else {
        // Original behavior: random selection
        newSpeakerId = sample(unplayedAvailableSpeakers);
      }

      const newSpeaker = this.speakers.find((s) => s.data.id === newSpeakerId);

      if (newSpeaker) {
        if (speaker) {
          speaker.clearListeners("trackFinished"); // will not loop when finished!
          this.fadeOutLoopFromLoopPoint(speaker);
        }

        this.playingTracks[i] = newSpeaker.data.id;
        this.emit("newSpeaker", newSpeaker);

        // Remove from unplayed list
        const index = unplayedAvailableSpeakers.indexOf(newSpeakerId);
        if (index > -1) {
          unplayedAvailableSpeakers.splice(index, 1);
        }

        // find a new random length;
        const lengths = this.mixParams.speakerConfig?.loopFractions ?? [1];
        const randomLength = sample(lengths);
        if (!randomLength) throw new Error(`Random length not found`);

        if (!this.playingTracks[0]) {
          throw new Error(`Base track not found`);
        }

        const baseTrack = this.getSpeakerTrackById(this.playingTracks[0]);
        if (!baseTrack?.buffer) throw new Error(`Base track buffer not found`);

        const baseTrackDuration = baseTrack.buffer.duration;
        // Check if this is a reverse playback (negative fraction)
        const isReverse = randomLength < 0;
        const duration = baseTrackDuration * Math.abs(randomLength);

        const panPosition =
          this.mixParams.speakerConfig?.effects?.pan?.[i - 1] ?? 0;

        if (!newSpeaker.buffer) {
          let now = this.audioContext.currentTime;
          // attach a one-time loaded listener to avoid duplicate callbacks across frequent updates
          const onLoaded = () => {
            try {
              newSpeaker.off("loaded", onLoaded);
            } catch {}
            if (!this.playingTracks.some((t) => t === newSpeaker.data.id))
              return;
            // offset;
            const currentTime = this.audioContext.currentTime;
            const offset = currentTime - now;
            // playing delayed loaded speaker
            newSpeaker.playWithConfig({
              duration,
              offset,
              fadeInDuration: FADE_IN_DURATION_SECONDS,
              times: Math.ceil(baseTrackDuration / duration),
              pan: panPosition,
              isReverse,
              isNewSpeaker: true,
            });
          };
          newSpeaker.on("loaded", onLoaded);
          newSpeaker.loadBuffer();
        }
        // playing the new speaker
        else
          newSpeaker.playWithConfig({
            duration,
            offset: 0,
            times: Math.ceil(baseTrackDuration / duration),
            fadeInDuration: FADE_IN_DURATION_SECONDS,
            pan: panPosition,
            isReverse,
            isNewSpeaker: true,
          });
      } else {
        this.playingTracks[i] = null;
      }
    }
  }

  fadeOutLoopFromLoopPoint(speaker: SpeakerTrack) {
    if (typeof speaker.loopConfig.pan !== "number") {
      throw new Error(`Speaker pan not found`);
    }

    if (typeof speaker.loopConfig.duration !== "number") {
      throw new Error(`Speaker duration not found`);
    }

    if (typeof speaker.loopConfig.times !== "number") {
      throw new Error(`Speaker times not found`);
    }

    this.emit("fadingOutLoop", speaker.data.id);

    // remaining duration;
    const remainingDuration = SpeakerUtils.findRemainingTime(
      this.audioContext.currentTime,
      speaker.startedAtContextTime,
      speaker.loopConfig.duration * speaker.loopConfig.times
    );

    const playedDuration =
      speaker.loopConfig.duration * speaker.loopConfig.times -
      remainingDuration;

    speaker.abortBufferSource();
    speaker.playWithConfig({
      duration: FADE_IN_DURATION_SECONDS,
      fadeInDuration: 0,
      offset: isNearlyZero(remainingDuration, 0.015) ? 0 : playedDuration,
      pan: speaker.loopConfig.pan,
      times: 1,
      isReverse: speaker.loopConfig.isReverse,
      isNewSpeaker: false, // This is a fade-out scenario, not a new speaker
    });
    if (speaker.bufferSourcePlaying) speaker.fadeOutAndStopBufferSource();
  }

  repeatLoopOnLoopPoint(track: SpeakerTrack) {
    if (!this.playingTracks[0]) {
      throw new Error(`Base track not found`);
    }

    const baseTrack = this.getSpeakerTrackById(this.playingTracks[0]);
    if (!baseTrack) {
      throw new Error(`Base track not found`);
    }
    const baseTrackDuration = baseTrack?.buffer?.duration;
    if (typeof baseTrackDuration !== "number") {
      throw new Error(`Base track duration not found`);
    }

    if (DEBUG_LOOP_SYNC) {
      console.log(
        `${SYNC_DEBUG_PREFIX} REPEAT_LOOP: Speaker ${
          track.data.id
        } repeating loop at ${this.audioContext.currentTime.toFixed(
          6
        )}s, baseDuration: ${baseTrackDuration.toFixed(6)}s`
      );
    }

    if (typeof track.loopConfig.pan !== "number") {
      throw new Error(`Track pan not found`);
    }

    if (typeof track.loopConfig.duration !== "number") {
      throw new Error(`Track duration not found`);
    }

    if (typeof track.loopConfig.times !== "number") {
      throw new Error(`Track times not found`);
    }

    if (track.bufferSourcePlaying) track.abortBufferSource();

    // check if is odd duration;
    const isOddDuration = !isNearlyZero(
      baseTrackDuration % track.loopConfig.duration
    );
    if (isOddDuration) {
      const groupStartTime = this.group.get(track.groupId);

      if (groupStartTime === null || groupStartTime === undefined) {
        throw new Error(
          `Tried to repeat track who's group is not started yet!`
        );
      }

      const currentTime = this.audioContext.currentTime;

      let newTimes = 0;

      // duration exceeding at current loop point;
      let exceededDuration =
        (currentTime - groupStartTime) % track.loopConfig.duration;

      if (isNearlyZero(exceededDuration)) {
        exceededDuration = 0;
      }

      let calculatedCurrentTime = currentTime;

      if (exceededDuration > 0) {
        newTimes += 1;
        calculatedCurrentTime += exceededDuration;
      }

      let nextLoopPointAt = currentTime + baseTrackDuration;

      while (calculatedCurrentTime < nextLoopPointAt) {
        newTimes += 1;
        calculatedCurrentTime += track.loopConfig.duration;
      }

      this.emit("repeatingTrack", {
        trackId: track.data.id,
        exceededDuration,
        newTimes,
      });

      console.debug(track.data.id, {
        exceededDuration,
        newTimes,
        baseTrackDuration,
        trackDuration: track.loopConfig.duration,
        groupStartTime,
        currentTime,
        nextLoopPointAt,
        trackId: track.data.id,
      });

      track.playWithConfig({
        duration: track.loopConfig.duration,
        fadeInDuration: 0,
        offset: exceededDuration,
        pan: track.loopConfig.pan,
        times: newTimes,
        isReverse: track.loopConfig.isReverse,
        isNewSpeaker: false, // This is a track repetition, not a new speaker
      });
    } else {
      this.emit("repeatingTrack", {
        trackId: track.data.id,
        exceededDuration: 0,
        newTimes: track.loopConfig.times,
      });
      track.playWithConfig({
        duration: track.loopConfig.duration,
        offset: 0,
        fadeInDuration: 0,
        pan: track.loopConfig.pan,
        times: baseTrackDuration / track.loopConfig.duration,
        isReverse: track.loopConfig.isReverse,
        isNewSpeaker: false, // This is a track repetition, not a new speaker
      });
    }
  }

  calculateVolumesByLocation() {
    this.speakers.filter((speaker) => {
      speaker.calculatedVolume = speaker.volumeByLocation(this.listenerPoint);
      return speaker.calculatedVolume > speaker.minVolume;
    });

    // Apply volume changes to all currently playing speakers
    // This ensures speakers fade out when listener moves away, even if they're not selected for updates
    this.playingTracks.forEach((trackId, index) => {
      if (trackId !== null) {
        const speaker = this.getSpeakerTrackById(trackId);
        if (speaker && speaker.bufferSourcePlaying) {
          // Reset low volume count if speaker volume is above minVolume
          if (speaker.calculatedVolume > speaker.minVolume) {
            this.lowVolumeCounts.delete(speaker.data.id);

            // Apply the new volume (only if not fading out)
            if (DEBUG_LOOP_SYNC) {
              console.log(
                `${SYNC_DEBUG_PREFIX} VOLUME_UPDATE: Speaker ${
                  speaker.data.id
                } volume updated to ${speaker.calculatedVolume.toFixed(3)}`
              );
            }
            speaker.fadeBufferSourceToVolume(speaker.calculatedVolume);
          } else if (
            speaker.calculatedVolume <= speaker.minVolume &&
            !this.fadingOutSpeakers.has(speaker.data.id)
          ) {
            // Increment low volume count
            const currentCount = this.lowVolumeCounts.get(speaker.data.id) || 0;
            const newCount = currentCount + 1;
            this.lowVolumeCounts.set(speaker.data.id, newCount);

            // Only start graceful fade-out after 3 consecutive low volume readings
            // This prevents premature fade-outs due to GPS accuracy issues
            if (newCount >= 3) {
              if (DEBUG_LOOP_SYNC) {
                console.log(
                  `${SYNC_DEBUG_PREFIX} SPEAKER_VOLUME_MIN: Speaker ${
                    speaker.data.id
                  } volume dropped to min for ${newCount} consecutive readings (${speaker.calculatedVolume.toFixed(
                    3
                  )}) - starting graceful fade-out`
                );
              }
              // Start graceful fade-out process
              this.startGracefulFadeOut(speaker, index);
            } else {
              if (DEBUG_LOOP_SYNC) {
                console.log(
                  `${SYNC_DEBUG_PREFIX} SPEAKER_VOLUME_LOW: Speaker ${
                    speaker.data.id
                  } volume low (${speaker.calculatedVolume.toFixed(
                    3
                  )}) - count: ${newCount}/3`
                );
              }
            }
          }
        }
      }
    });
  }

  getSpeakerTrackById(id: number) {
    const found = this.speakers.find((s) => s.data.id === id);
    if (!found) throw new Error(`Speaker track not found: ${id}`);
    return found;
  }

  /**
   * Brings the engine up to date while listening (Roundware.refreshSpeakers):
   * edited speakers take their new data in place, keeping their track, group
   * and audio, so one that's playing carries on; new ones (a looping
   * participant's layer, another listener's) join their root speaker's
   * group, so they play in sync with it. Then the mix follows: volumes from
   * the listener's position, and what's loaded and playing.
   */
  updateSpeakers(added: ISpeakerData[], updated: ISpeakerData[]) {
    for (const data of updated) {
      this.speakers.find((s) => s.data.id === data.id)?.updateData(data);
    }
    if (added.length) {
      const all = [...this.speakers.map((s) => s.data), ...added];
      for (const data of added) {
        if (this.speakers.some((s) => s.data.id === data.id)) continue;
        const groupId = SpeakerUtils.getRootForSpeaker(data, all);
        const track = new SpeakerTrack({
          data,
          audioContext: this.audioContext,
          config: this.speakerConfig,
          groupId,
          masterMixerNode: this.masterEffects.dryInput,
          masterEffectsSendNode: this.masterEffects.sendInput,
        });
        this.speakers.push(track);
        if (!this.group.has(groupId)) this.group.set(groupId, null);
        if (this.loadingStrategy === LoadingStrategy.PREFETCH) track.loadBuffer();
        this.emit("newSpeaker", track);
      }
    }
    // Before the listener's position is known there's no mix to update;
    // the first location update builds it with these speakers in it.
    if ((!added.length && !updated.length) || !this.mixParams.listenerPoint) return;
    this.calculateVolumesByLocation();
    this.updateParams(this.mixParams);
  }

  /**
   * Start a graceful 4-second fade-out for a speaker that has gone out of range
   */
  private startGracefulFadeOut(speaker: SpeakerTrack, slotIndex: number) {
    // Mark speaker as fading out
    this.fadingOutSpeakers.add(speaker.data.id);

    // Start the fade-out process
    speaker.fadeOutAndStopBufferSource();

    // Set up cleanup after fade completes
    setTimeout(() => {
      // Remove from playing tracks and clean up
      this.playingTracks[slotIndex] = null;
      this.fadingOutSpeakers.delete(speaker.data.id);
      this.lowVolumeCounts.delete(speaker.data.id); // Clean up low volume count
      this.emit("replacingWithNone", speaker.data.id);

      if (DEBUG_LOOP_SYNC) {
        console.log(
          `${SYNC_DEBUG_PREFIX} SPEAKER_FADE_COMPLETE: Speaker ${speaker.data.id} fade-out completed - removed from playing tracks`
        );
      }
    }, 4000); // 4-second fade duration
  }

  /**
   * Check if a speaker is configured to always play when available
   */
  private isAlwaysOnSpeaker(speakerId: number): boolean {
    const alwaysOnSpeakers =
      this.mixParams.speakerConfig?.alwaysOnWhenAvailable || [];
    return alwaysOnSpeakers.includes(speakerId);
  }

  /**
   * Ensure all available always-on speakers are playing
   */
  private ensureAlwaysOnSpeakersArePlaying() {
    const alwaysOnSpeakers =
      this.mixParams.speakerConfig?.alwaysOnWhenAvailable || [];

    // Find available always-on speakers that are not currently playing
    const availableAlwaysOnSpeakers = this.speakers.filter((speaker) => {
      return (
        alwaysOnSpeakers.includes(speaker.data.id) &&
        speaker.calculatedVolume > speaker.minVolume &&
        !this.playingTracks.includes(speaker.data.id)
      );
    });

    // Add available always-on speakers to playing tracks
    for (const speaker of availableAlwaysOnSpeakers) {
      // Find an available slot (skip slot 0 which is for base track)
      let availableSlot = -1;
      for (let i = 1; i < this.mode.maxRandom; i++) {
        if (this.playingTracks[i] === null) {
          availableSlot = i;
          break;
        }
      }

      if (availableSlot !== -1) {
        this.playingTracks[availableSlot] = speaker.data.id;
        this.emit("newSpeaker", speaker);

        // Start playing the speaker
        if (!this.playingTracks[0]) {
          throw new Error(`Base track not found`);
        }

        const baseTrack = this.getSpeakerTrackById(this.playingTracks[0]);
        if (!baseTrack?.buffer) throw new Error(`Base track buffer not found`);

        const baseTrackDuration = baseTrack.buffer.duration;
        const lengths = this.mixParams.speakerConfig?.loopFractions ?? [1];
        const randomLength = sample(lengths);
        if (!randomLength) throw new Error(`Random length not found`);

        // Check if this is a reverse playback (negative fraction)
        const isReverse = randomLength < 0;
        const duration = baseTrackDuration * Math.abs(randomLength);
        const panPosition =
          this.mixParams.speakerConfig?.effects?.pan?.[availableSlot - 1] ?? 0;

        if (!speaker.buffer) {
          let now = this.audioContext.currentTime;
          const onLoaded = () => {
            try {
              speaker.off("loaded", onLoaded);
            } catch {}
            if (!this.playingTracks.some((t) => t === speaker.data.id)) return;
            const currentTime = this.audioContext.currentTime;
            const offset = currentTime - now;
            speaker.playWithConfig({
              duration,
              offset,
              fadeInDuration: FADE_IN_DURATION_SECONDS,
              times: Math.ceil(baseTrackDuration / duration),
              pan: panPosition,
              isReverse,
              isNewSpeaker: true,
            });
          };
          speaker.on("loaded", onLoaded);
          speaker.loadBuffer();
        } else {
          speaker.playWithConfig({
            duration,
            offset: 0,
            times: Math.ceil(baseTrackDuration / duration),
            fadeInDuration: FADE_IN_DURATION_SECONDS,
            pan: panPosition,
            isReverse,
            isNewSpeaker: true,
          });
        }
      }
    }
  }

  get latestBaseTrack() {
    this.calculateVolumesByLocation();
    // find speakers available in this region
    const availableSpeakers = this.speakers.filter((speaker) => {
      return speaker.calculatedVolume > speaker.minVolume;
    });

    this.emit(
      "speakersAvailable",
      availableSpeakers.map((s) => s.data.id)
    );

    // prioritize always-on speakers for base track selection
    const alwaysOnAvailable = availableSpeakers.filter((speaker) =>
      this.isAlwaysOnSpeaker(speaker.data.id)
    );

    let baseSpeaker;
    if (alwaysOnAvailable.length > 0) {
      // if there are always-on speakers available, use them for base track selection
      baseSpeaker = SpeakerUtils.findBaseSpeaker(
        alwaysOnAvailable.map((s) => s.data),
        this.listenerPoint
      );
    } else {
      // fall back to normal base speaker selection
      baseSpeaker = SpeakerUtils.findBaseSpeaker(
        availableSpeakers.map((s) => s.data),
        this.listenerPoint
      );
    }

    // find base track
    const baseTrack = this.speakers.find(
      (track) => track.data.id === baseSpeaker?.id
    );
    return baseTrack;
  }

  get currentBaseTrackId() {
    return this.playingTracks[0];
  }

  // getters
  get listenerPoint() {
    const lP = this.mixParams.listenerPoint;
    if (!lP) throw new Error(`Listener Point missing in mixParams`);
    return lP.geometry;
  }

  get loadingStrategy() {
    return SpeakerUtils.getLoadingStrategy(
      this.mixParams.speakerConfig?.mode || "progressive-sync"
    );
  }

  get speakerConfig(): SpeakerConfig {
    return this.mixParams.speakerConfig ?? ({} as SpeakerConfig);
  }

  /** Whether a speaker's audio is ready or on its way: decoded or being
   *  fetched (looping mode), or its stream readied (classic). The map draws
   *  speakers that aren't as not loaded. */
  isLoaded(track: SpeakerTrack) {
    if (this.isClassic) return this.classic.has(track.data.id);
    return !!track.buffer || !!track.request;
  }

  /** Classic (v2's) speakers rather than looping mode's base plus random. */
  get isClassic() {
    return this.mode.mode === PlayingMode.NORMAL;
  }

  /** Hand the speakers from one player to the other. Looping mode's decoded
   *  recordings are let go: classic streams them. */
  private switchPlayer() {
    this.wasClassic = this.isClassic;
    if (this.isClassic) {
      this.speakers.forEach((track) => {
        track.clearListeners("trackFinished");
        track.clearListeners("trackAborted");
        if (track.bufferSourcePlaying) track.abortBufferSource();
        this.clearVariantPreprocessingTimer(track.data.id);
        track.unload();
      });
      this.playingTracks = [];
      if (this.playing) {
        this.classic.play(this.speakers, null, this.speakerConfig);
      }
    } else {
      this.classic.releaseAll();
      this.playingTracks = [];
    }
  }

  get mode() {
    return SpeakerUtils.getMode(
      this.mixParams.speakerConfig?.mode ||
        "progressive-sync-basePlusMax5Random"
    );
  }

  /**
   * Preprocess variant switching to reduce loop point drift
   * This method processes the new variant buffer 50ms before the loop point
   */
  private preprocessVariantSwitch(speaker: SpeakerTrack) {
    if (!speaker.shouldSwitchVariant()) {
      return; // No variant switch needed
    }

    const newVariantUri = speaker.selectNextVariant();
    const newVariantBuffer = speaker.getVariantBuffer(newVariantUri);

    if (!newVariantBuffer) {
      console.warn(
        `Variant buffer not found for ${newVariantUri}, falling back to current method`
      );
      return;
    }

    // Get current loop configuration
    const { duration, times, isReverse } = speaker.loopConfig;
    if (!duration || !times) {
      console.warn("Missing loop configuration for variant preprocessing");
      return;
    }

    // Process the new variant buffer with current configuration
    const effectsConfig = { ...speaker.config?.effects };
    if (speaker.getVariantUris().length > 0 && newVariantUri !== speaker.uri) {
      effectsConfig.microFadeInDurationInMs =
        speaker.config.variantCrossfadeDurationMs ?? 1000;
    }

    try {
      const processedBuffer = new BufferEffectsProcessor(
        newVariantBuffer,
        this.audioContext,
        effectsConfig
      )
        .composeBuffer({
          duration,
          times,
          fadeInDuration: 0, // No fade for preprocessing
          fadeInStartVolume: 1.0,
          isReverse,
        })
        .getBuffer();

      // Store the preprocessed buffer
      this.preprocessedVariantBuffers.set(speaker.data.id, processedBuffer);
      console.log(
        `🎵 VARIANT: Preprocessed buffer for speaker ${speaker.data.id} (${newVariantUri})`
      );

      // Schedule the micro-fade down to happen only 15ms before loop point
      this.scheduleMicroFadeDown(speaker);
    } catch (error) {
      console.error("Error preprocessing variant buffer:", error);
    }
  }

  /**
   * Schedule micro-fade down to happen 15ms before loop point
   */
  private scheduleMicroFadeDown(speaker: SpeakerTrack) {
    // Calculate time until next loop point
    const currentTime = this.audioContext.currentTime;
    const baseTrackId = this.playingTracks[0];
    const baseTrack = baseTrackId
      ? this.getSpeakerTrackById(baseTrackId)
      : null;

    if (!baseTrack?.buffer) {
      return; // No base track to sync with
    }

    const timeUntilNextLoop = SpeakerUtils.timeUntilClosestLoopPoint({
      currentTime,
      startTime: this.group.get(baseTrack.groupId) ?? currentTime,
      duration: baseTrack.buffer.duration,
    });

    // Schedule fade-down to start 15ms before loop point
    const fadeDownDelay = (timeUntilNextLoop - this.MICRO_FADE_DURATION) * 1000;

    if (fadeDownDelay > 0) {
      setTimeout(() => {
        this.startMicroFadeDown(speaker);
      }, fadeDownDelay);
    } else {
      // If we're too close to loop point, start fade immediately
      this.startMicroFadeDown(speaker);
    }
  }

  /**
   * Start micro-fade down of current variant before loop point
   */
  private startMicroFadeDown(speaker: SpeakerTrack) {
    if (!speaker.bufferSourcePlaying || !speaker.getGainNode()) {
      return;
    }

    const gainNode = speaker.getGainNode()!;
    const currentVolume = gainNode.gain.value;
    const targetVolume = 0.001; // Nearly zero

    // Schedule micro-fade down
    gainNode.gain.cancelScheduledValues(this.audioContext.currentTime);
    gainNode.gain.setValueAtTime(currentVolume, this.audioContext.currentTime);
    gainNode.gain.linearRampToValueAtTime(
      targetVolume,
      this.audioContext.currentTime + this.MICRO_FADE_DURATION
    );
  }

  /**
   * Apply preprocessed variant buffer at loop point
   */
  private applyPreprocessedVariant(speaker: SpeakerTrack) {
    const preprocessedBuffer = this.preprocessedVariantBuffers.get(
      speaker.data.id
    );
    if (!preprocessedBuffer) {
      if (DEBUG_LOOP_SYNC) {
        console.log(
          `${SYNC_DEBUG_PREFIX} VARIANT_APPLY: No preprocessed buffer available for speaker ${speaker.data.id}`
        );
      }
      return false; // No preprocessed buffer available
    }

    if (DEBUG_LOOP_SYNC) {
      console.log(
        `${SYNC_DEBUG_PREFIX} VARIANT_APPLY: Applying preprocessed buffer for speaker ${
          speaker.data.id
        } at ${this.audioContext.currentTime.toFixed(6)}s`
      );
    }

    // Clear the preprocessed buffer
    this.preprocessedVariantBuffers.delete(speaker.data.id);

    // Abort current buffer source
    if (speaker.bufferSourcePlaying) {
      speaker.abortBufferSource();
    }

    // Create new buffer source with preprocessed buffer
    const newBufferSource = this.audioContext.createBufferSource();
    newBufferSource.buffer = preprocessedBuffer;
    newBufferSource.loop = false;
    speaker.setBufferSource(newBufferSource);

    // Reconnect audio graph
    const gainNode = speaker.getGainNode();
    if (gainNode) {
      newBufferSource.connect(gainNode);
    }

    // Start playback immediately
    const currentTime = this.audioContext.currentTime;
    newBufferSource.start(currentTime);
    speaker.bufferSourcePlaying = true;
    speaker.startedAtContextTime = currentTime;

    // Set up track finished handler
    newBufferSource.onended = () => {
      if (!newBufferSource || !newBufferSource.buffer) {
        throw new Error(
          "Previously playing source was not cleared before track ended"
        );
      }
      speaker.bufferSourcePlaying = false;
      const remainingTime = SpeakerUtils.findRemainingTime(
        this.audioContext.currentTime,
        speaker.startedAtContextTime,
        newBufferSource.buffer.duration
      );
      speaker.clearBufferSourcePublic();
      if (
        remainingTime <= 0.05 ||
        Math.abs(newBufferSource.buffer.duration - remainingTime) <= 0.05
      ) {
        speaker.emit("trackFinished");
      } else {
        speaker.emit("trackAborted", remainingTime);
      }
    };

    // Micro-fade up
    this.startMicroFadeUp(speaker);

    return true;
  }

  /**
   * Start micro-fade up of new variant after loop point
   */
  private startMicroFadeUp(speaker: SpeakerTrack) {
    const gainNode = speaker.getGainNode();
    if (!gainNode) {
      return;
    }

    const targetVolume = speaker.calculatedVolume;

    // Schedule micro-fade up
    gainNode.gain.cancelScheduledValues(this.audioContext.currentTime);
    gainNode.gain.setValueAtTime(0.001, this.audioContext.currentTime);
    gainNode.gain.linearRampToValueAtTime(
      targetVolume,
      this.audioContext.currentTime + this.MICRO_FADE_DURATION
    );
  }

  /**
   * Schedule variant preprocessing for a speaker
   */
  private scheduleVariantPreprocessing(speaker: SpeakerTrack) {
    // Clear any existing timer
    this.clearVariantPreprocessingTimer(speaker.data.id);

    // Calculate time until next loop point
    const currentTime = this.audioContext.currentTime;
    const baseTrackId = this.playingTracks[0];
    const baseTrack = baseTrackId
      ? this.getSpeakerTrackById(baseTrackId)
      : null;

    if (!baseTrack?.buffer) {
      if (DEBUG_LOOP_SYNC) {
        console.log(
          `${SYNC_DEBUG_PREFIX} VARIANT_SCHEDULE: No base track buffer for speaker ${speaker.data.id}`
        );
      }
      return; // No base track to sync with
    }

    const timeUntilNextLoop = SpeakerUtils.timeUntilClosestLoopPoint({
      currentTime,
      startTime: this.group.get(baseTrack.groupId) ?? currentTime,
      duration: baseTrack.buffer.duration,
    });

    if (DEBUG_LOOP_SYNC) {
      console.log(
        `${SYNC_DEBUG_PREFIX} VARIANT_SCHEDULE: Speaker ${
          speaker.data.id
        }, timeUntilNext: ${timeUntilNextLoop.toFixed(
          6
        )}s, preprocessingTime: ${this.VARIANT_PREPROCESSING_TIME}s`
      );
    }

    // Only schedule if we have enough time for preprocessing
    if (timeUntilNextLoop > this.VARIANT_PREPROCESSING_TIME) {
      const preprocessingDelay =
        (timeUntilNextLoop - this.VARIANT_PREPROCESSING_TIME) * 1000;

      if (DEBUG_LOOP_SYNC) {
        console.log(
          `${SYNC_DEBUG_PREFIX} VARIANT_SCHEDULE: Scheduling preprocessing for speaker ${
            speaker.data.id
          } in ${preprocessingDelay.toFixed(1)}ms`
        );
      }

      const timer = setTimeout(() => {
        this.preprocessVariantSwitch(speaker);
        this.variantPreprocessingTimers.delete(speaker.data.id);
      }, preprocessingDelay);

      this.variantPreprocessingTimers.set(speaker.data.id, timer);
    } else {
      if (DEBUG_LOOP_SYNC) {
        console.log(
          `${SYNC_DEBUG_PREFIX} VARIANT_SCHEDULE: Not enough time for preprocessing speaker ${
            speaker.data.id
          } (${timeUntilNextLoop.toFixed(6)}s <= ${
            this.VARIANT_PREPROCESSING_TIME
          }s)`
        );
      }
    }
  }

  /**
   * Clear variant preprocessing timer for a speaker
   */
  private clearVariantPreprocessingTimer(speakerId: number) {
    const timer = this.variantPreprocessingTimers.get(speakerId);
    if (timer) {
      clearTimeout(timer);
      this.variantPreprocessingTimers.delete(speakerId);
    }
    // Also clear any preprocessed buffer
    this.preprocessedVariantBuffers.delete(speakerId);
  }

  /**
   * Start periodic timing check to detect audio context drift
   */
  private startTimingCheck() {
    this.stopTimingCheck();
    this.lastTimingCheck = this.audioContext.currentTime;

    this.timingCheckInterval = setInterval(() => {
      const currentTime = this.audioContext.currentTime;
      const expectedTime = this.lastTimingCheck + 0.1; // 100ms intervals
      const drift = currentTime - expectedTime;

      // Track drift history for analysis
      this.driftHistory.push(drift);
      if (this.driftHistory.length > this.maxDriftHistory) {
        this.driftHistory.shift();
      }

      if (Math.abs(drift) > 0.005) {
        // More than 5ms drift
        const avgDrift =
          this.driftHistory.reduce((a, b) => a + b, 0) /
          this.driftHistory.length;
        const maxDrift = Math.max(...this.driftHistory.map(Math.abs));
        const minDrift = Math.min(...this.driftHistory.map(Math.abs));

        console.log(
          `${SYNC_DEBUG_PREFIX} TIMING_DRIFT: Audio context drift detected: ${(
            drift * 1000
          ).toFixed(2)}ms at ${currentTime.toFixed(6)}s (avg: ${(
            avgDrift * 1000
          ).toFixed(2)}ms, max: ${(maxDrift * 1000).toFixed(2)}ms, min: ${(
            minDrift * 1000
          ).toFixed(2)}ms)`
        );

        // If we detect a large drift, it might indicate audio context issues
        if (Math.abs(drift) > 0.05) {
          // 50ms or more
          console.log(
            `${SYNC_DEBUG_PREFIX} TIMING_DRIFT: LARGE DRIFT DETECTED! This may indicate audio context suspension, browser tab switching, or system audio issues.`
          );
        }
      }

      this.lastTimingCheck = currentTime;
    }, 100);
  }

  /**
   * Stop timing check
   */
  private stopTimingCheck() {
    if (this.timingCheckInterval) {
      clearInterval(this.timingCheckInterval);
      this.timingCheckInterval = null;
    }
  }

  /**
   * Switch variant synchronously at loop point - no preprocessing delays
   */
  private switchVariantSynchronously(
    speaker: SpeakerTrack,
    newVariantUri: string
  ) {
    if (DEBUG_LOOP_SYNC) {
      console.log(
        `${SYNC_DEBUG_PREFIX} VARIANT_SYNC: Switching speaker ${
          speaker.data.id
        } to ${newVariantUri} at ${this.audioContext.currentTime.toFixed(6)}s`
      );
    }

    // Get the new variant buffer
    const newVariantBuffer = speaker.getVariantBuffer(newVariantUri);
    if (!newVariantBuffer) {
      console.warn(
        `Variant buffer not found for ${newVariantUri}, falling back to repeatLoopOnLoopPoint`
      );
      speaker.abortBufferSource();
      this.repeatLoopOnLoopPoint(speaker);
      return;
    }

    // Abort current buffer source
    if (speaker.bufferSourcePlaying) {
      speaker.abortBufferSource();
    }

    // Create new buffer source with the new variant
    const newBufferSource = this.audioContext.createBufferSource();
    newBufferSource.buffer = newVariantBuffer;
    newBufferSource.loop = false;
    speaker.setBufferSource(newBufferSource);

    // Reconnect audio graph
    const gainNode = speaker.getGainNode();
    if (gainNode) {
      newBufferSource.connect(gainNode);
    }

    // Start playback immediately at current time
    const currentTime = this.audioContext.currentTime;
    newBufferSource.start(currentTime);
    speaker.bufferSourcePlaying = true;
    speaker.startedAtContextTime = currentTime;

    // Set up track finished handler
    newBufferSource.onended = () => {
      if (!newBufferSource || !newBufferSource.buffer) {
        throw new Error(
          "Previously playing source was not cleared before track ended"
        );
      }
      speaker.bufferSourcePlaying = false;
      const remainingTime = SpeakerUtils.findRemainingTime(
        this.audioContext.currentTime,
        speaker.startedAtContextTime,
        newBufferSource.buffer.duration
      );
      speaker.clearBufferSourcePublic();
      if (
        remainingTime <= 0.05 ||
        Math.abs(newBufferSource.buffer.duration - remainingTime) <= 0.05
      ) {
        speaker.emit("trackFinished");
      } else {
        speaker.emit("trackAborted", remainingTime);
      }
    };

    if (DEBUG_LOOP_SYNC) {
      console.log(
        `${SYNC_DEBUG_PREFIX} VARIANT_SYNC: Speaker ${
          speaker.data.id
        } started new variant at ${currentTime.toFixed(6)}s`
      );
    }
  }

  toString() {
    return "Roundware Speaker Engine";
  }
}
