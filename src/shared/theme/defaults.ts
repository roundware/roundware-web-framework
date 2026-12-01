// The Roundware default look, for when there is no /config/ to supply one.
//
// TWIN: roundware-server-v3/src/app/core/theme.py (COLOR_ROLES, DEFAULT_FONT,
// STYLE_CHOICES)
// is the source of truth: /config/ always sends a project's effective theme,
// defaults included, so in a deployed app these values are never read. They
// cover local dev mode, which boots without /config/. Keep the two in step.

export interface IThemeSettings {
	/** Brand color: buttons, highlights, anything you can tap. */
	primary: string;
	/** Backdrop color: behind the intro, the recording steps, full-screen messages. */
	secondary: string;
	/** Card color: cards and panels on the backdrop or the map. */
	background: string;
	/** A Google Fonts family name. */
	fontFamily: string;
}

export const DEFAULT_THEME: IThemeSettings = {
	primary: '#5B8ED6',
	secondary: '#15233A',
	background: '#FFFFFF',
	fontFamily: 'Inria Sans',
};

/**
 * Style choices, by name; src/styles/index.ts turns them into sizes. Each
 * default is how the app looked before they existed.
 */
export interface IThemeStyle {
	/** Cards, panels and dialogs. */
	corners: 'square' | 'slight' | 'rounded' | 'round';
	/** Buttons such as Enter, Next and Record. */
	buttons: 'square' | 'rounded' | 'pill';
	/** Button labels in capitals, or as written. */
	buttonText: 'upper' | 'normal';
	/** All of the app's text, in proportion. */
	textSize: 'small' | 'standard' | 'large';
	/** Light or dark: as the colors are, either one (the other worked out
	 *  from them), or the visitor's device. Sent only when chosen. */
	appearance?: Appearance;
	/** How dark the splash background image is made behind the intro text,
	 *  as a percentage ("0"–"85"). Sent only when chosen; 55 otherwise. */
	splashDarkening?: string;
	/** The same for the Home screen's background image (docs/025). */
	homeDarkening?: string;
	/** Home's image buttons: their label on the image, or the image alone
	 *  ("over" / "none"). Sent only when chosen; "over" otherwise. */
	homeButtonLabels?: string;
}

export type Appearance = 'colors' | 'light' | 'dark' | 'auto';

export const DEFAULT_STYLE: IThemeStyle = {
	corners: 'slight',
	buttons: 'rounded',
	buttonText: 'upper',
	textSize: 'standard',
};

