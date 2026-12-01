// ---------------------------------------------------------------------------
// Starting to listen: one place for what the intro, the map's launch button
// and the sound control all did, each with its own copy.
//
// - The mixer starts with the project's own speaker and playback settings.
//   They're passed at activation because the framework is created before the
//   project's settings have loaded (src/providers/ServerConfigProvider.tsx).
// - What plays is what the listener has chosen in the filters, which start
//   as the project's "selected by default" items (ui_items.is_default;
//   src/providers/URLProvider.tsx).
// - A contribution needs a chosen tag in every Listen group: any within a
//   group, all across groups (Halsey, 2026-11-20). One with no tag in a
//   group's category doesn't play. A group the listener hasn't narrowed
//   (nothing selected by default, or left out of a shared link) counts as
//   all its tags. The map and the sound go by the same selection
//   (listenSelection).
// ---------------------------------------------------------------------------
import type { IUiConfig } from '../types';

// What these functions use of a Roundware client. Written out rather than
// the class: the apps import the client from the framework's bundle, whose
// declarations TypeScript counts as different from ../roundware's. Methods,
// so their parameters compare loosely.
interface Roundware {
	uiConfig?: IUiConfig;
	listenerLocation: unknown;
	activateMixer(params: object): Promise<unknown>;
	mixer: { updateParams(params: object): void };
}
import type { GeoListenModeType, ITagGroup } from '../types';

// GeoListenMode.MANUAL (mixer.ts), written out: importing the mixer here
// would put a second copy of it in each app's bundle, beside the
// framework's own.
const MANUAL: GeoListenModeType = 1;
import type { IConfig } from './configTypes';
import { filterKey } from './utils/filters';

export type ChosenTags = Record<string, number[]> | null;

/** The items each Listen group starts with: those selected by default. */
export function defaultListenSelection(groups: ITagGroup[] | undefined): { group: ITagGroup; tagIds: number[] }[] {
	return (groups ?? [])
		.map((group) => ({ group, tagIds: group.display_items.filter((i) => i.default_state).map((i) => i.tag_id) }))
		.filter(({ tagIds }) => tagIds.length > 0);
}

/** Every Listen group's tags in play, by filter key: what's chosen in it,
 *  else all its tags. With nothing chosen at all (before the filters start,
 *  or once they're reset after a recording), the project's starting
 *  selection. */
export function listenSelection(groups: ITagGroup[] | undefined, chosen: ChosenTags): Record<string, number[]> {
	const start = chosen ?? Object.fromEntries(defaultListenSelection(groups).map(({ group, tagIds }) => [filterKey(group), tagIds]));
	return Object.fromEntries(
		(groups ?? []).map((group) => {
			const picked = start[filterKey(group)];
			return [filterKey(group), picked?.length ? picked : group.display_items.map((i) => i.tag_id)];
		})
	);
}

/** What the mixer filters by: the tags of each Listen group (a chosen one
 *  in every group), and the same flat, for the older framework and logs. */
export function listenParams(roundware: Roundware, chosen: ChosenTags): { listenTagGroups: number[][]; listenTagIds: number[] } {
	const groups = Object.values(listenSelection(roundware.uiConfig?.listen, chosen));
	return { listenTagGroups: groups, listenTagIds: groups.flat() };
}

/** Activate the mixer for listening, with the project's settings. */
export async function startMixer(roundware: Roundware, config: IConfig, chosen: ChosenTags): Promise<void> {
	await roundware.activateMixer({
		geoListenMode: MANUAL,
		speakerConfig: config.listen.speaker,
		keepPausedAssets: config.listen.keepPausedAssets === true,
	});
	roundware.mixer.updateParams({
		listenerLocation: roundware.listenerLocation,
		minDist: 0,
		maxDist: 0,
		recordingRadius: 0,
		...listenParams(roundware, chosen),
	});
}
