// ---------------------------------------------------------------------------
// A project's effective config: the app's local defaults, then the project's
// ui_config_json, then its columns. Shared by the web app
// (ServerConfigProvider) and the native app.
// ---------------------------------------------------------------------------
import { cloneDeep, isArray, mergeWith } from 'lodash';
import type { IConfig } from './configTypes';
import type { IUIConfigJSON } from './serverConfig';
import { speakerModeFor } from './speakerMode';
import { RolePalette, resolveRoleColors } from './theme/roleColors';

/**
 * lodash merge combines arrays *by index*, which is wrong for config: a server
 * value of `loopFractions: [1, 1]` over a local default of `[0.5, 0.5, 1, 1, 1]`
 * would yield `[1, 1, 1, 1, 1]`, leaking the local tail through. Arrays in this
 * config are always complete values (loopFractions, pan, speakerPolygonColors,
 * assetTypeDisplay, defaultSpeakTags…), so replace them wholesale.
 */
function replaceArrays(_target: unknown, source: unknown) {
	if (isArray(source)) return source;
	return undefined; // anything else: fall through to lodash's default merge
}

/**
 * Translate the project's snake_case column values into the config shape.
 *
 * These are the settings that exist as real columns on `projects` because the
 * server reads them; see docs/009-configuration.md.
 */
function columnOverrides(projectData: Record<string, any>): IUIConfigJSON {
	const speak: Record<string, unknown> = {};
	const features: Record<string, unknown> = {};

	if (projectData.recording_method) {
		speak.recordingMethod = projectData.recording_method;
		// Derived, not configured. Synchronized looping only works through
		// speakers — the playback engine has no asset-sync — so "looping" and
		// "uploads become speakers" are the same decision wearing two names.
		// uploadAsSpeaker was inherited from the template this
		// app was copied from, where it read like a development toggle; keeping
		// it independently settable only allowed contradictory projects.
		// See roundware-server-v3/docs/009-configuration.md §7 decision 1.
		speak.uploadAsSpeaker = projectData.recording_method === 'looping';
	}
	if (projectData.allow_photos !== undefined) speak.allowPhotos = projectData.allow_photos;
	if (projectData.allow_text !== undefined) speak.allowText = projectData.allow_text;
	if (projectData.allow_speak_tags !== undefined) speak.allowSpeakTags = projectData.allow_speak_tags;
	if (projectData.speaker_shape_scale !== undefined) speak.speakerShapeScale = projectData.speaker_shape_scale;
	if (projectData.speaker_attenuation_distance !== undefined) {
		speak.attenuationDistance = projectData.speaker_attenuation_distance;
	}

	// Guard the enum: an unrecognised column value should fall back to the local
	// default rather than override it with something the renderer cannot handle.
	// "leaf" was "beechLeaf" until 2026-10-17, and projects (imported ones
	// among them) may still say so.
	if (projectData.speaker_shape === 'circle' || projectData.speaker_shape === 'leaf' || projectData.speaker_shape === 'beechLeaf') {
		speak.speakerShape = projectData.speaker_shape === 'beechLeaf' ? 'leaf' : projectData.speaker_shape;
	}

	if (projectData.survey_link) features.surveyLink = projectData.survey_link;
	if (projectData.auto_reset_time_sec !== undefined) {
		features.autoResetTimeSeconds = projectData.auto_reset_time_sec;
	}

	const overrides: Record<string, unknown> = {};
	if (Object.keys(speak).length) overrides.speak = speak;
	if (Object.keys(features).length) overrides.features = features;
	return overrides as IUIConfigJSON;
}

/** The speaker player by recording method, when the project hasn't
 *  chosen one (speakerMode.ts). */
function speakerModeDefault(projectData: Record<string, any>, loopingMode: string): IUIConfigJSON {
	return { listen: { speaker: { mode: speakerModeFor(projectData, loopingMode) } } } as IUIConfigJSON;
}

/**
 * Builds the effective config for the project this page is serving.
 *
 * Layers, lowest precedence first:
 *
 *   1. local defaults    (the app's: configDefaults plus its own; the
 *                         speaker player by recording method,
 *                         speakerModeDefault)
 *   2. ui_config_json    (per-project, free-form — anything in config.ts)
 *   3. project columns   (per-project, server-authoritative)
 *
 * Columns are applied last and therefore win. That is deliberate: the server
 * reads those columns to make decisions, so if ui_config_json could override
 * one, the client and server would act on different values. See
 * docs/009-configuration.md.
 *
 * Note there is no allow-list. Any key present in ui_config_json overrides the
 * matching default at any depth, so a new config option is usable per-project
 * with no change to this file. Validation of what may appear in
 * ui_config_json belongs on the server.
 */
export function mergeProjectConfig(
	localConfig: IConfig,
	projectData: Record<string, any> | undefined,
	palette?: RolePalette
): { config: IConfig; serverConfig: IUIConfigJSON | null } {
	// Map colors may name a theme role ("accent", "base/25", …) so their
	// defaults follow the project's branding; turn those into colors here,
	// once, so nothing downstream has to know (theme/roleColors.ts). The
	// palette is the colors in use: light or dark, worked out (colorsFor).
	const withColors = (config: IConfig): IConfig => ({
		...config,
		map: resolveRoleColors(config.map, palette),
	});

	// Project hasn't loaded yet — local config as-is.
	if (!projectData) return { config: withColors(localConfig), serverConfig: null };

	const uiConfig: IUIConfigJSON = projectData.ui_config_json || {};
	const columns = columnOverrides(projectData);

	// The combined server-side view, for consumers that want to know what the
	// server specified rather than the merged result.
	const serverConfig = mergeWith({}, uiConfig, columns, replaceArrays) as IUIConfigJSON;

	const config = withColors(
		mergeWith(
			cloneDeep(localConfig),
			speakerModeDefault(projectData, localConfig.listen.speaker.mode),
			uiConfig,
			columns,
			replaceArrays
		) as IConfig
	);
	return { config, serverConfig };
}
