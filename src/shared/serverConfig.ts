/**
 * Shape of the `ui_config_json` field stored on the Project model in the v3
 * server. Admins set these per-project; the web app deep-merges them over the
 * local defaults in src/config.ts. See docs/009-configuration.md.
 *
 * This type is *derived from* IConfig rather than hand-listed. Before the merge
 * became a deep merge, an allow-list decided which keys took effect, and this
 * type was a hand-maintained mirror of that list — so it silently fell out of
 * date and under-described what was actually settable. Deriving it means the
 * type cannot drift from what is mergeable.
 */

import type { IConfig } from './configTypes';

/**
 * Recursively optional, except arrays.
 *
 * Arrays are deliberately left whole: the merge replaces them wholesale rather
 * than combining by index (see replaceArrays in ServerConfigProvider), so a
 * partial array would misrepresent what happens at runtime.
 */
export type DeepPartial<T> = T extends (infer _U)[]
	? T
	: T extends object
		? { [K in keyof T]?: DeepPartial<T[K]> }
		: T;

/**
 * The full shape of `project.data.ui_config_json`.
 *
 * Any key from IConfig may appear, at any depth. There is no `theme`: the
 * app's colors and font come from branding alone (server docs/015).
 *
 * NOTE: settings backed by a real column on `projects` (recording_method,
 * allow_photos, allow_text, allow_speak_tags, speaker_shape,
 * speaker_shape_scale, speaker_attenuation_distance,
 * survey_link, auto_reset_time_sec, default_language_id) are authoritative from
 * the column and will override anything set for them here.
 */
export type IUIConfigJSON = DeepPartial<IConfig>;
