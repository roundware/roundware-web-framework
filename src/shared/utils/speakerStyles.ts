/**
 * Speaker visual state resolution.
 *
 * Determines which visual state a speaker is in and resolves the final
 * style by overlaying state overrides onto the speaker's idle base values.
 *
 * States in priority order (highest first):
 *   playing > current_session > recent > not_loaded > idle
 *
 * Resolution rule per property:
 *   - If the active state specifies a non-null value → use it (always overrides)
 *   - If null → keep the idle base value (from speaker DB record or palette fallback)
 *
 * Colors and opacity are always kept separate:
 *   - All hex colors are stripped of alpha channels before use
 *   - Opacity is controlled exclusively via fill_opacity / stroke_opacity
 *   - This prevents double-opacity from embedded alpha + separate opacity value
 */

import type { IConfig, SpeakerStateName, SpeakerStateConfig } from '../configTypes';
import { isValidColor, getBaseColor } from './colors';

/** Resolved style with no nulls — ready to pass to Google Maps Polygon options */
export interface ResolvedSpeakerStyle {
  fillColor: string;
  fillOpacity: number;
  strokeColor: string;
  strokeOpacity: number;
  strokeWeight: number;
  zIndex: number | undefined;
}

/** Input data about the speaker needed for style resolution */
export interface SpeakerStyleInput {
  fill_color: string | null | undefined;
  border_color: string | null | undefined;
  fallbackColor: string; // from getColorForIndex(index)
  baseZIndex: number | undefined; // from creation-time sort
}

/**
 * Strips alpha channel from a hex color, returning just #RRGGBB.
 * If the color is invalid, returns the fallback.
 */
function stripAlpha(color: string, fallback: string): string {
  const base = getBaseColor(color);
  return base ?? fallback;
}

/**
 * Determines the highest-priority active state for a speaker.
 * Priority: playing > current_session > recent > not_loaded > idle
 */
export function determineSpeakerState(flags: {
  isPlaying: boolean;
  isCurrentSession: boolean;
  isRecent: boolean;
  isNotLoaded?: boolean;
}): SpeakerStateName {
  if (flags.isPlaying) return 'playing';
  if (flags.isCurrentSession) return 'current_session';
  if (flags.isRecent) return 'recent';
  if (flags.isNotLoaded) return 'not_loaded';
  return 'idle';
}

/**
 * Resolves the final visual style for a speaker polygon.
 *
 * 1. Builds idle base from speaker DB record (fill_color, border_color) with fallbacks
 *    - Colors are stripped of any alpha channel (opacity is always separate)
 *    - Opacity defaults come from speakerDisplayDefaults
 * 2. Gets the active state's config
 * 3. Overlays ALL non-null state properties onto the idle base
 */
export function resolveSpeakerStyle(
  speaker: SpeakerStyleInput,
  activeState: SpeakerStateName,
  stateConfig: SpeakerStateConfig,
  displayDefaults: { strokeWeight: number; strokeOpacity: number; fillOpacity: number },
): ResolvedSpeakerStyle {
  const dbFillColor = speaker.fill_color;
  const dbBorderColor = speaker.border_color;

  // --- Build idle base from DB record with fallbacks ---
  // Always strip alpha from colors — opacity is controlled separately
  const fallbackColor = stripAlpha(speaker.fallbackColor, "#0000FF");

  const baseFillColor = isValidColor(dbFillColor)
    ? stripAlpha(dbFillColor, fallbackColor)
    : fallbackColor;

  const baseStrokeColor = isValidColor(dbBorderColor)
    ? stripAlpha(dbBorderColor, baseFillColor)
    : baseFillColor; // fallback: use fill color for stroke

  const resolved: ResolvedSpeakerStyle = {
    fillColor: baseFillColor,
    fillOpacity: displayDefaults.fillOpacity,
    strokeColor: baseStrokeColor,
    strokeOpacity: displayDefaults.strokeOpacity,
    strokeWeight: displayDefaults.strokeWeight,
    zIndex: speaker.baseZIndex,
  };

  // --- Apply state overrides (non-null values always win) ---
  // A project config from before a state existed has the defaults merged in
  // (ServerConfigProvider); this only guards a hand-built config.
  const style = stateConfig[activeState] ?? stateConfig.idle;

  if (style.fill_color !== null) {
    resolved.fillColor = style.fill_color;
  }

  if (style.fill_opacity !== null) {
    resolved.fillOpacity = style.fill_opacity;
  }

  if (style.stroke_color !== null) {
    resolved.strokeColor = style.stroke_color;
  }

  if (style.stroke_opacity !== null) {
    resolved.strokeOpacity = style.stroke_opacity;
  }

  if (style.stroke_weight !== null) {
    resolved.strokeWeight = style.stroke_weight;
  }

  // z_index_boost: use as absolute z-index when non-zero
  if (style.z_index_boost !== 0) {
    resolved.zIndex = style.z_index_boost;
  }

  return resolved;
}

/**
 * How many of the newest speakers are drawn as Recent: map.recentSpeakerCount
 * in looping projects (0, the default, is none), and none in others — their
 * speakers are authored, not participants' loops. It read `|| 5`, so the
 * default 0 meant five, in every project.
 */
export function recentSpeakerCount(config: IConfig): number {
  if (config.speak.recordingMethod !== 'looping') return 0;
  return Math.max(0, config.map.recentSpeakerCount ?? 0);
}
