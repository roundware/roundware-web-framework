// ---------------------------------------------------------------------------
// The Roundware app defaults: every setting, before a project's own
// (mergeProjectConfig) are laid over them. Shared by the web and native apps;
// each app passes where its server is and layers anything of its own (the web
// app's deploy-time config.json). Field by field docs: configTypes.ts.
// ---------------------------------------------------------------------------
import type { IConfig } from './configTypes';
import { LOOPING_SPEAKER_MODE } from './speakerMode';

/** Where the app's server is, and the project it starts with. */
export interface ConfigProject {
  apiUrl: string;
  serverUrl: string;
  id: number;
}

export function configDefaults(project: ConfigProject): IConfig {
  return {
    locale: "en",
    debugMode: false,

    project: {
      apiUrl: project.apiUrl,
      serverUrl: project.serverUrl,
      id: project.id,
      initialLocation: {
        latitude: 21.1458,
        longitude: 79.0882,
      },
    },

    listen: {
      availableListenModes: "device",
      keepPausedAssets: true,
      geoListenMode: "device",
      autoplay: false,
      speakerUpdateInterval: 30000,
      speaker: {
        // Looping projects'; the rest default to "classic"
        // (ServerConfigProvider's speakerModeDefault).
        mode: LOOPING_SPEAKER_MODE,
        loop: true,
        acceptableDelayMs: 50,
        syncCheckInterval: 2500,
        replaceWithNoneProbability: 0.0,
        loopPointUpdateProbability: 0.9,
        slotConsiderationProbability: 0.8,
        speakerRotationProbability: 0.9,
        // Load a speaker's loop within this many meters of where it starts
        // being heard; farther ones are unloaded. Memory only: what plays is
        // set by volume. (Was 5, read by the framework as 5 km.)
        prefetchDistanceMeters: 50,
        // loopFractions: [1/8, 1/4, 1/2, 5/8, 3/4, 1/1, 1/1, 1/1, 1/1, 1/2, 1/2],
        loopFractions: [
          // 1/8,
          // 1/4,1/4,1/4,1/4,
          1/2,1/2,
          1/1,1/1,1/1,1/1,1/1,1/1,1/1,1/1,
          // -1/1,
          // -1/2,
          // -1/8,
          // -1/4,
        ],
        effects: {
          delayTimeInMs: 250,
          feedback: 0.1,
          wetDryRatio: 0.2,
          reverbRoomSize: 0.4,
          reverbDamping: 0.3,
          pan: [-0.8, -0.4, 0.4, 0.8],
        },
        // Variant URI configuration for speaker audio variants
        minVariantLoops: 2, // Minimum loops per variant (default: 2)
        maxVariantLoops: 3, // Maximum loops per variant (default: 4)
        variantCrossfadeDurationMs: 1000, // Crossfade duration in milliseconds (default: 1000)
        newSpeakerFadeInDurationMs: 2000,
        // Speaker ids that always play when in range. Was [416] — one of
        // the original app's speakers — in every project's defaults.
        alwaysOnWhenAvailable: [],
        prioritizeNewlySubmitted: true, // Enable/disable the feature (default: true)
        newlySubmittedPriorityDurationMs: 60000, // How long to prioritize (default: 30000ms = 30 seconds)
        // GPS smoothing params
        geoSmoothingEnabled: true,
        geoSmoothingAlpha: 0.12,
        geoSmoothingMinAccuracyMeters: 15,
        geoSmoothingMinEmitDeltaMeters: 3.0,   // 0 disables deadband (e.g., try 2.5 for walking)
        geoSmoothingResetJumpMeters: 40,
        geoUpdateThrottleMs: 1000
      },
    },

    speak: {
      allowPhotos: true,
      allowText: true,
      allowSpeakTags: false,
      defaultSpeakTags: [],
      // Always replaced by the project's recording_method column (and
      // uploadAsSpeaker derived from it, ServerConfigProvider); these are the
      // column's own defaults, not the original app's.
      recordingMethod: "standard",
      uploadAsSpeaker: false,
      baseRecordingLoopSelectionMethod: "all", // "all" | "oldest" | "topAncestor"
      speakerShape: "leaf",
      speakerShapeScale: 1.00,
      attenuationDistance: 3,
      beatsPerLoop: 8,
      clickTrack: {
        enabled: true,
        volume: 1.0,
        balanceRatio: 0.8, // Ratio for balancing click track against speaker audio (0.0 = no click, 1.0 = full click)
      },
      micRecordingEffects: false, // Disable real-time effects during recording for better reliability

      /** volume levels for looping recording review stage */
      loopingRecordingVolumes: {
        baseLoopVolume: 0.2,    // Lower base loop volume for review
        userRecordingVolume: 1.0, // Higher user recording volume for review
      },

      /** effects for looping recording playback review stage */
      loopingRecordingPlaybackEffects: {
        enabled: true,
        compression: {
          threshold: -20,    // Significant compression to level out auto-gain issues
          knee: 20,
          ratio: 12,         // High ratio for aggressive compression
          attack: 0.01,      // Fast attack
          release: 0.25,     // Moderate release
        },
        delay: {
          time: 0.0,         // No delay - turn off entirely
          feedback: 0.0,     // No feedback
          wetDryRatio: 0.0,  // No wet signal - delay completely off
        },
        reverb: {
          gain: 0.3,         // Moderate reverb for ambience
          roomSize: 0.4,     // Smaller room size to minimize click track weirdness
          damping: 1.0,      // Higher damping to reduce click track weirdness
          wetDryRatio: 0.3,  // Low wet/dry ratio to minimize click track weirdness
        },
      },

      // === ADVANCED AUDIO PROCESSING MINIMIZATION ===
      // These settings help minimize on-board processing in headphones and external mics
      audioProcessingMinimization: {
        enabled: true,                    // Enable comprehensive audio processing minimization
        enableLevelMonitoring: true,      // Monitor audio levels to avoid triggering external AGC
        enableAdaptiveGain: true,         // Automatically adjust gain to stay in "safe zone"
        targetLevel: 0.3,                 // Target audio level (0-1 scale, 0.3 = 30%) to avoid external processing
        sampleRate: 48000,                // Higher sample rate for better quality
        sampleSize: 24,                   // Higher bit depth if supported
        channelCount: 1,                  // Mono recording to avoid stereo processing
        latencyHint: 'balanced',          // Minimal buffering
        // The browser's own processing, off by default so recordings stay
        // untouched; a project can turn them on (admin Audio lab), e.g. for
        // recording at a noisy event.
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        validateConstraints: true,        // Validate that constraints are being applied (debug only)
      },
    },

    map: {
      infoWindowItems: {
        available: [
          "date",
          "tags",
          "description",
          "audio",
          "photo",
          "text",
          "actions",
        ],
        actionItems: ["like", "flag", "share"],
      },

      zoom: {
        high: 22,
        low: 20,
        walking: 22,
        walkingMin: 18, // Minimum zoom level in walking mode (allows zooming out a few levels)
      },
      speakerDisplay: "polygons",
      // Colors here may name a theme role — "accent", "base", "text" (the
      // text on the base), or with an opacity, "accent/25" — so the defaults
      // follow the project's branding (theme/roleColors.ts). A hex color in ui_config_json still
      // overrides any of them, and a speaker's own colors win over all.
      speakerPolygonColors: [
        ["accent/25", "accent"],
        ["base/25", "base"],
      ],
      speakerDisplayDefaults: {
        strokeWeight: 2,
        strokeOpacity: 1.0,
        fillOpacity: 0.25,
      },
      // Consolidated speaker state styles, edited in the admin's Map appearance
      // Priority order: playing > current_session > recent > not_loaded > idle
      // null = keep the speaker's base value (its own colors, else the palette;
      // speakerDisplayDefaults for the rest)
      speakerStateStyles: {
        playing: {
          fill_color: null,           // keep speaker's DB color
          fill_opacity: 0.2,
          stroke_color: "base",       // base-color border when playing
          stroke_opacity: 1.0,
          stroke_weight: 2,
          z_index_boost: 2000,
        },
        current_session: {
          fill_color: "accent",       // your own contribution: accent fill…
          fill_opacity: 0.4,
          stroke_color: "text",       // …with a border in the text-on-base color
          stroke_opacity: 1.0,
          stroke_weight: 3,
          z_index_boost: 2500,
        },
        recent: {
          fill_color: null,           // keep speaker's DB color
          fill_opacity: null,         // keep idle opacity
          stroke_color: "accent",     // accent border highlight
          stroke_opacity: 0.3,
          stroke_weight: 1,
          z_index_boost: 0,
        },
        not_loaded: {
          // Its audio isn't loaded (out of range, or not yet): outline only
          fill_color: null,
          fill_opacity: 0,
          stroke_color: null,         // keep speaker's DB color
          stroke_opacity: 0.5,
          stroke_weight: 1,
          z_index_boost: 0,
        },
        idle: {
          // Ready: loaded, not playing
          fill_color: null,           // keep speaker's DB color
          fill_opacity: 0.15,         // low fill when not active
          stroke_color: null,         // keep speaker's DB color
          stroke_opacity: 0.0,        // hide border by default
          stroke_weight: 1,
          z_index_boost: 0,
        },
      },
      // Extra polygon layers for session-created speakers (not style overrides)
      sessionCreatedRenderEffects: {
        inner_stroke_color: "text",
        inner_stroke_opacity: 0.0,
        outer_glow_color: "auto",     // "auto" uses stroke color
        outer_glow_opacity: 0.3,
      },
      // Number of most recent speakers to highlight
      recentSpeakerCount: 0,
      speakerConnectorStyles: {
        // === CURVE BEHAVIOR (applies to both arc and bezier) ===
        curveType: "bezier",
        curveIntensity: [0.05, 0.5],
        organicVariations: true,
        noiseIntensity: 0.0,

        // === BEZIER-SPECIFIC SETTINGS ===
        bezier: {
          waveIntensity: [0.2, 0.6],
          asymmetry: 0,
          complexity: "wavy",
          waveAmplitude: 0.0,
        },

        // === MARKER STYLING ===
        markers: {
          size: 2,
          borderColor: "text",
          borderWeight: 2,
          fill: "auto",
          opacity: 1.0,
          zIndex: 2000,
        },

        // === LINE STYLING ===
        lines: {
          weight: 0.5,
          color: "text",
          opacity: 0.3,
          zIndex: 1000,
        },
      },
      showBoundsMarkers: false,
      showListenerLocationMarker: false,
      bounds: "none",
      boundsPoints: {
        swLat: 3,
        swLng: 5,
        neLat: 5,
        neLng: 43,
      },
      assetTypeDisplay: ["audio", "photo", "text"],

      assetDisplay: "circle",
      // The project's own marker and cluster images, when it has uploaded them
      // (server docs/041): their size, and where a marker sits on its spot.
      assetMarkerSize: 40,
      assetMarkerAnchor: "center",
      clusterShowCount: true,
      // On by default: in map mode the circle is what tells a listener which
      // assets are in range, and zooming is how they widen or narrow it.
      // The original app turned it off; that was its choice, not the default.
      rangeCircleOverlayVisible: true,
      listenMapOverlayDisplay: false,
      /**
       * Where the map overlay image sits, set in the admin's map editor.
       * `latitude`/`longitude` fall back to the project's own location. Width is
       * on the ground, in meters; height follows the image's aspect ratio. See
       * utils/mapOverlayGeometry.ts.
       */
      mapOverlay: {
        latitude: null,
        longitude: null,
        widthMeters: 50,
        rotation: 0,
        opacity: 0.6,
      },
      /**
       * A Google Maps style array. `null` means Google's standard map. The
       * minimal style in styles/map-style.ts (the original app's, the default until
       * 2026-10-16) is a preset in the admin's Map appearance — kept in code
       * so the defaults document doesn't carry 300 lines of styling.
       */
      googleMapsStyle: null,
    },

    ui: {
      navLogoHeight: 60,
      listenSidebar: {
        defaultOpen: false,
        active: true,
        filter: {
          active: true,
          available: ["date", "tags", "description"],
        },
        history: {
          active: true,
          available: {
            available: [
              "date",
              "description",
              "photo",
              "text",
              "audio",
              "actions",
            ],
            actionItems: ["share"],
          },
          infoCardDefaultCollapsed: false,
        },
      },

      mapHeader: {
        enabled: false,
        darkening: 30,
      },

      listenTransport: {
        includeSkipForwardButton: false,
        includeSkipBackButton: false,
      },
    },

    features: {
      autoConcludeDuration: 992,
      concludeDuration: 2,
      surveyLink: "https://forms.gle/nMfJNPozSW1KFddu7",
      autoResetTimeSeconds: 0,

      speakerToggleIds: [],
    },
  };
}
