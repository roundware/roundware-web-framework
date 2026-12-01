// ---------------------------------------------------------------------------
// How a participant moves through the app (server docs/025): what opens
// first, what the opening screen offers, where recording leads. One place
// for it — every screen asks here rather than deciding for itself.
//
// Two settings (the project's ui_config_json.flow, resolved by the server
// into the boot config): the splash on or off, and opening on the map
// ("listen", as always) or on Home. Everything else follows from the
// project: with Listen off it's record only (always standard recording,
// and the splash always shows), with Speak off it's listen only; Home is
// only for projects that do both. Looping changes the recorder, not the
// flow.
// ---------------------------------------------------------------------------
import type { IBootConfig, IBootFlow } from './bootConfig';

export type Screen = 'splash' | 'home' | 'listen' | 'speak';

export interface Flow {
	/** Listen and Speak both, or one of them. */
	kind: 'both' | 'listenOnly' | 'recordOnly' | 'neither';
	/** The splash comes first. */
	splash: boolean;
	/** The project opens on Home (both Listen and Speak only). */
	home: boolean;
	/** Where the app opens. */
	first: Screen;
	/** Where the splash's button leads (null: nowhere to go). */
	afterSplash: Exclude<Screen, 'splash'> | null;
	/** The map's logo goes back to Home. */
	logoGoesHome: boolean;
	/** What the Thank You screen offers after Submit. */
	afterSubmit: { listen: boolean; makeAnother: boolean; share: boolean; home: boolean };
}

const DEFAULT_FLOW: IBootFlow = { splash: true, opening: 'listen' };

export function resolveFlow(
	flow: IBootFlow | undefined,
	project: { listen_enabled?: boolean; speak_enabled?: boolean; recording_method?: string } | undefined
): Flow {
	const f = flow ?? DEFAULT_FLOW;
	const listen = project?.listen_enabled !== false;
	const speak = project?.speak_enabled !== false;
	const looping = project?.recording_method === 'looping';
	const kind: Flow['kind'] = listen && speak ? 'both' : listen ? 'listenOnly' : speak ? 'recordOnly' : 'neither';
	const home = kind === 'both' && f.opening === 'home';
	// Record only always shows the splash: opening on the first recording
	// step would be strange. With neither, the splash is all there is.
	const splash = kind === 'recordOnly' || kind === 'neither' ? true : f.splash;
	const afterSplash: Flow['afterSplash'] =
		kind === 'neither' ? null : home ? 'home' : kind === 'recordOnly' ? 'speak' : 'listen';
	return {
		kind,
		splash,
		home,
		first: splash ? 'splash' : afterSplash ?? 'splash',
		afterSplash,
		logoGoesHome: home,
		afterSubmit: {
			listen: listen,
			// Not for looping yet (docs/025): another loop, and sharing a
			// loop, which is a speaker rather than a contribution.
			makeAnother: !looping,
			share: !looping,
			home,
		},
	};
}

/** The flow for a project, from its boot config. */
export function flowFor(boot: IBootConfig | null | undefined): Flow {
	return resolveFlow(boot?.flow, boot?.project);
}
