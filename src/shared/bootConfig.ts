// ---------------------------------------------------------------------------
// The boot config (server GET /config/): which project an app serves and how
// to show it — branding, theme, wording, languages, the flow — before the
// Roundware client connects. Shared by the web app (which finds its project
// from its address) and the native app (from a link or the project list).
// ---------------------------------------------------------------------------
import type { IThemeStyle } from './theme/defaults';

export interface IBootBranding {
	/** The project's custom CSS (server docs/029), checked; "" for none. */
	custom_css?: string;
	// Uploaded branding files. The server declares the full set at
	// GET /branding/schema/ and emits one key per slot: `<slot>_url` (a string)
	// for single slots, `<slot>_urls` (a list) for multiple ones. The named
	// ones below are those the app currently places; the index signature covers
	// slots added server-side that nothing renders yet.
	logo_url: string | null;
	intro_logo_url?: string | null;
	splash_background_url?: string | null;
	banner_url?: string | null;
	favicon_url?: string | null;
	map_overlay_url?: string | null;
	speaker_image_url?: string | null;
	// The listen map's contributions (server docs/041).
	marker_image_url?: string | null;
	marker_playing_image_url?: string | null;
	cluster_images_urls?: string[];
	welcome_audio_url?: string | null;
	sponsor_logos_urls?: string[];
	click_tracks_urls?: string[];
	// The listen map's header bar (config ui.mapHeader).
	map_header_url?: string | null;
	// The Home screen (server docs/025).
	home_background_url?: string | null;
	home_listen_image_url?: string | null;
	home_speak_image_url?: string | null;
	home_tagline?: string;
	home_listen_label?: string;
	home_speak_label?: string;
	theme: {
		palette?: { primary?: string; secondary?: string; onPrimary?: string; onSecondary?: string };
		mode?: 'dark' | 'light';
		fontFamily?: string;
	} & Record<string, unknown>;
	google_font_family?: string;
	app_title?: string;
	app_subtitle?: string;
	app_byline?: string;
	intro_button_text?: string;
	// Info-panel content. The panel builds a tab per non-empty field, so a
	// project that fills none of these gets a single generated About tab.
	about_html?: string;
	credits_html?: string;
	artists_html?: string;
	exhibition_html?: string;
	info_tabs_json?: Array<{ label?: string; html?: string }>;
	help_json?: Array<{ screen?: string; title?: string; description?: string | string[]; icon?: string }>;
	[key: string]: unknown;
}

export interface IBootProject {
	id: number;
	name?: string;
	description?: string;
	latitude?: number;
	longitude?: number;
	// What the project does, for the flow (src/flows.ts).
	listen_enabled?: boolean;
	speak_enabled?: boolean;
	recording_method?: 'standard' | 'looping';
	// No ui_config_json here — the boot endpoint does not return it. It arrives
	// with the framework's project data and is merged by ServerConfigProvider.
	[key: string]: unknown;
}

export interface IBootConfig {
	// unavailable: the test site switched off; offline: the live site
	// switched off, its address kept (server docs/021).
	status: 'ok' | 'coming_soon' | 'unavailable' | 'offline' | 'closed';
	preview?: boolean;
	project?: IBootProject;
	languages?: { id: number; code: string; name: string }[];
	default_language?: string | null;
	// The language chosen for this visit from the visitor's preferences
	// (src/language.ts; server docs/017).
	language?: string | null;
	branding?: IBootBranding | null;
	// The look: the project's colors and font over the Roundware defaults,
	// always complete (server docs/015). Absent in dev mode.
	theme?: {
		palette?: { primary?: string; secondary?: string; onPrimary?: string; onSecondary?: string };
		fontFamily?: string;
		style?: Partial<IThemeStyle>;
		/** Null when headings use the text font. */
		headingFontFamily?: string | null;
	};
	// False once the tenant's plan is past its contribution pause (server
	// docs/013). Absent in dev mode, which means open.
	contributions_open?: boolean;
	// Which site this address is (src/site.ts; server docs/021).
	site?: 'live' | 'test';
	// How the app starts, resolved by the server (src/flows.ts; docs/025).
	// Absent in dev mode: the splash, then Listen.
	flow?: IBootFlow;
	// The author's own analytics, on the live site only (GoogleAnalytics.tsx;
	// server projects.google_analytics_id). Empty: none.
	// ask_first: visitors are asked before it loads, unless the organization
	// asks itself (projects.analytics_consent_by_org).
	analytics?: { google_analytics_id?: string; ask_first?: boolean };
	// The "Made with Roundware" link (RoundwareCredit.tsx; server docs/038):
	// false only where the project turned it off on a plan that allows it.
	credit?: boolean;
}

export interface IBootFlow {
	splash: boolean;
	opening: 'listen' | 'home';
}

/** Which project to load: by the web address it's deployed at, a preview
 *  from the admin (any project, any deploy state), or by id, as the native
 *  app does: a published project's live site, or its test site with
 *  `site: 'test'` (server docs/042). */
export type BootQuery =
	| { hostname: string }
	| { preview: true; projectId: number; token: string }
	| { projectId: number; site?: 'test' };

/**
 * Fetches the boot config. `languages` is the visitor's preferences, best
 * first, comma-separated (e.g. "es-MX,es,en"): the server picks the
 * project's language from them (server docs/017).
 */
export async function fetchBootConfig(apiUrl: string, query: BootQuery, languages?: string): Promise<IBootConfig> {
	const params = new URLSearchParams();
	if ('hostname' in query) params.set('hostname', query.hostname);
	else {
		if ('preview' in query) {
			params.set('preview', '1');
			params.set('token', query.token);
		}
		params.set('project_id', String(query.projectId));
		if ('site' in query && query.site) params.set('site', query.site);
	}
	if (languages) params.set('lang', languages);
	const resp = await fetch(`${apiUrl.replace(/\/$/, '')}/config/?${params}`);
	if (!resp.ok) throw new Error(`Boot config fetch failed (${resp.status})`);
	return (await resp.json()) as IBootConfig;
}
