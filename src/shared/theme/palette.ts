// The project's colors and style choices worked out for drawing: text that
// reads on each color, light or dark mode, and the style choices as sizes
// (server docs/015). Shared by the web app's MUI theme (src/styles) and the
// native app's theme. Moved from the web app's src/styles/index.ts.
import { DEFAULT_STYLE, DEFAULT_THEME, IThemeSettings, IThemeStyle } from './defaults';

/** A hex color's red, green and blue, 0–255 (black if it isn't one). */
export const rgbOf = (hex: string): number[] => {
	const full = hex.trim().replace(/^#([a-f\d])([a-f\d])([a-f\d])$/i, '#$1$1$2$2$3$3');
	const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(full);
	return m ? [1, 2, 3].map((i) => parseInt(m[i], 16)) : [0, 0, 0];
};

/** Relative luminance of a hex color, per WCAG. */
export const relativeLuminance = (hex: string): number => {
	const [r, g, b] = rgbOf(hex).map((v) => {
		const c = v / 255;
		return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The W3C threshold for choosing black over white text on a color. */
export const isLightColor = (hex: string): boolean => relativeLuminance(hex) > 0.179;

/** WCAG contrast ratio between two colors, 1 to 21. */
export const contrast = (a: string, b: string): number => {
	const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
};

/** The color t of the way from a to b (hex in, hex out). */
export const mix = (a: string, b: string, t: number): string => {
	const [x, y] = [rgbOf(a), rgbOf(b)];
	return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};

/** Move a color toward `toward` until it stands out from `on` (3:1, as
 *  WCAG asks of buttons and other things you tap). */
export const standOut = (color: string, on: string, toward: string): string => {
	let c = color;
	for (let i = 0; i < 8 && contrast(c, on) < 3; i++) c = mix(c, toward, 0.2);
	return c;
};

export type Palette = Pick<IThemeSettings, 'primary' | 'secondary' | 'background'>;

/**
 * The project's colors in light or dark mode (server docs/015). Authors
 * choose one set of colors; whichever mode the Card color already is stays
 * exactly as chosen, and the other is worked out from it:
 *
 *   dark   cards near-black, tinted toward the Brand color; a light
 *          Backdrop darkened; the Brand color lightened if it would vanish
 *   light  cards near-white, tinted the same way; the Brand color darkened
 *          if it would vanish. The Backdrop stays: light cards on a dark
 *          backdrop is the default look.
 */
export const colorsFor = (colors: Palette, mode: 'light' | 'dark' | null): Palette => {
	if (!mode || isLightColor(colors.background) === (mode === 'light')) return colors;
	if (mode === 'dark') {
		const background = mix('#1A1B1F', colors.primary, 0.08);
		return {
			background,
			secondary: isLightColor(colors.secondary) ? mix('#0E0F12', colors.secondary, 0.25) : colors.secondary,
			primary: standOut(colors.primary, background, '#ffffff'),
		};
	}
	const background = mix('#FFFFFF', colors.primary, 0.04);
	return { background, secondary: colors.secondary, primary: standOut(colors.primary, background, '#000000') };
};

/** Text colors that read on a surface of the given color. */
export const textOn = (hex: string) =>
	isLightColor(hex)
		? { primary: 'rgba(0, 0, 0, 0.87)', secondary: 'rgba(0, 0, 0, 0.6)', disabled: 'rgba(0, 0, 0, 0.38)' }
		: { primary: '#ffffff', secondary: 'rgba(255, 255, 255, 0.7)', disabled: 'rgba(255, 255, 255, 0.5)' };

// The style choices as sizes (server core/theme.py STYLE_CHOICES). "slight",
// "rounded", "upper" and "standard" reproduce the look from before the
// choices existed.
export const CORNER_RADIUS: Record<IThemeStyle['corners'], number> = { square: 0, slight: 4, rounded: 12, round: 20 };
// The permission dialogs were rounder than other cards (20); they stay a step
// rounder at every setting.
export const DIALOG_RADIUS: Record<IThemeStyle['corners'], number> = { square: 0, slight: 20, rounded: 24, round: 32 };
export const BUTTON_RADIUS: Record<IThemeStyle['buttons'], number> = { square: 4, rounded: 12, pill: 999 };
export const FONT_SIZE: Record<IThemeStyle['textSize'], number> = { small: 13, standard: 14, large: 16 };

export const pickStyle = (style: Partial<IThemeStyle> | undefined): IThemeStyle => {
	const s = { ...DEFAULT_STYLE };
	if (style?.corners && style.corners in CORNER_RADIUS) s.corners = style.corners;
	if (style?.buttons && style.buttons in BUTTON_RADIUS) s.buttons = style.buttons;
	if (style?.buttonText === 'normal' || style?.buttonText === 'upper') s.buttonText = style.buttonText;
	if (style?.textSize && style.textSize in FONT_SIZE) s.textSize = style.textSize;
	return s;
};

/** Text on a filled color, as MUI's contrastText picks it: white when it
 *  stands out 3:1, else near-black. */
export const contrastTextOn = (hex: string): string =>
	contrast('#ffffff', hex) >= 3 ? '#ffffff' : 'rgba(0, 0, 0, 0.87)';

/** A project's look, worked out for an app that draws it itself (the native
 *  app): the web app's MUI theme holds the same values. */
export interface Look {
	/** Brand, Backdrop and Card colors, for the mode. */
	primary: string;
	secondary: string;
	background: string;
	/** Text on a Brand-colored button. */
	onPrimary: string;
	/** Text drawn straight onto the backdrop. */
	onBackdrop: string;
	/** Text on cards: main, softer, disabled. */
	text: { primary: string; secondary: string; disabled: string };
	dark: boolean;
	fontFamily: string;
	headingFontFamily: string | null;
	style: IThemeStyle;
	cornerRadius: number;
	dialogRadius: number;
	buttonRadius: number;
	fontSize: number;
	/** How dark the splash and Home background images are made, 0–1. */
	splashDarkening: number;
	homeDarkening: number;
}

const darkening = (value: string | undefined): number => {
	const n = Number(value ?? 55);
	return Number.isFinite(n) ? Math.min(Math.max(n, 0), 100) / 100 : 0.55;
};

/**
 * The look from the boot config's theme (always complete from /config/;
 * the defaults when absent). `mode` is light or dark, or null for the colors
 * as they are; the app works it out from the project's appearance choice.
 */
export function resolveLook(
	theme:
		| {
				palette?: Partial<Palette>;
				fontFamily?: string;
				headingFontFamily?: string | null;
				style?: Partial<IThemeStyle>;
		  }
		| undefined,
	mode: 'light' | 'dark' | null = null
): Look {
	const chosen: Palette = { primary: DEFAULT_THEME.primary, secondary: DEFAULT_THEME.secondary, background: DEFAULT_THEME.background };
	(Object.keys(chosen) as (keyof Palette)[]).forEach((k) => {
		const v = theme?.palette?.[k];
		if (v) chosen[k] = v;
	});
	const c = colorsFor(chosen, mode);
	const style = pickStyle(theme?.style);
	return {
		...c,
		onPrimary: contrastTextOn(c.primary),
		onBackdrop: isLightColor(c.secondary) ? '#000000' : '#ffffff',
		text: textOn(c.background),
		dark: !isLightColor(c.background),
		fontFamily: theme?.fontFamily || DEFAULT_THEME.fontFamily,
		headingFontFamily: theme?.headingFontFamily || null,
		style,
		cornerRadius: CORNER_RADIUS[style.corners],
		dialogRadius: DIALOG_RADIUS[style.corners],
		buttonRadius: BUTTON_RADIUS[style.buttons],
		fontSize: FONT_SIZE[style.textSize],
		splashDarkening: darkening(theme?.style?.splashDarkening),
		homeDarkening: darkening(theme?.style?.homeDarkening),
	};
}

/** Light, dark or as the colors are, from the project's appearance choice
 *  and whether the device is in dark mode. */
export function modeFor(appearance: string | undefined, deviceDark: boolean): 'light' | 'dark' | null {
	if (appearance === 'auto') return deviceDark ? 'dark' : 'light';
	if (appearance === 'light' || appearance === 'dark') return appearance;
	return null;
}
