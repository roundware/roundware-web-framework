// The project's colors and style choices worked out for drawing: the text on
// each color, light or dark mode, and the style choices as sizes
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

/** The colors a project chose: Accent and Base, and the text on each
 *  (absent: automatic). */
export type Palette = Pick<IThemeSettings, 'primary' | 'secondary' | 'onPrimary' | 'onSecondary'>;

/** Automatic text on a color, one rule everywhere (2026-12-04): white when it
 *  stands out 3:1, as MUI's contrastText picks, else near-black (#212121 is
 *  MUI's rgba(0,0,0,.87) on white, as a solid color). */
export const contrastTextOn = (hex: string): string => (contrast('#ffffff', hex) >= 3 ? '#ffffff' : '#212121');

/** A dark surface: one whose automatic text is white. */
export const isDarkSurface = (hex: string): boolean => contrast('#ffffff', hex) >= 3;

/** A hex color as rgba() at an opacity. */
export const withAlpha = (hex: string, a: number): string => `rgba(${rgbOf(hex).join(', ')}, ${a})`;

/** The project's colors worked out for drawing. */
export interface Colors {
	/** Accent, for the mode. */
	primary: string;
	/** Base, for the mode. */
	secondary: string;
	/** Text on the Accent: chosen, or automatic. */
	onPrimary: string;
	/** Text on the Base: chosen, or automatic. */
	onSecondary: string;
	/** The Accent where it is a thin mark or text on the Base (a tab's
	 *  underline, step bars, a checkbox, a slider): the Accent when it stands
	 *  out 3:1 there, else the text on base. Filled Accent buttons carry their
	 *  own text and use the Accent itself. */
	accentOnBase: string;
	/** Whether the Base is dark (its automatic text is white). */
	dark: boolean;
}

/** A chosen text color when it reads on `on` (4.5:1, WCAG's body text), or
 *  always when `keep`; else automatic. */
const textFor = (chosen: string | null | undefined, on: string, keep: boolean): string =>
	chosen && (keep || contrast(chosen, on) >= 4.5) ? chosen : contrastTextOn(on);

/**
 * The project's colors in light or dark mode (server docs/015). Authors
 * choose one set; whichever mode the Base color already is stays exactly as
 * chosen, and the other is worked out from it:
 *
 *   dark   the Base near-black, keeping a little of its hue; the Accent
 *          lightened if it would vanish on it
 *   light  the Base near-white, the same way; the Accent darkened if it
 *          would vanish
 *
 * A chosen text color stays as chosen in the project's own colors (the admin
 * warns when it reads poorly); in a worked-out mode it is kept only where it
 * still reads, else it is automatic.
 */
export const colorsFor = (chosen: Palette, mode: 'light' | 'dark' | null): Colors => {
	let { primary, secondary } = chosen;
	const derived = !!mode && isDarkSurface(secondary) !== (mode === 'dark');
	if (derived && mode === 'dark') {
		secondary = mix('#121317', secondary, 0.2);
		primary = standOut(primary, secondary, '#ffffff');
	} else if (derived) {
		secondary = mix('#FFFFFF', secondary, 0.06);
		primary = standOut(primary, secondary, '#000000');
	}
	const onSecondary = textFor(chosen.onSecondary, secondary, !derived);
	return {
		primary,
		secondary,
		onPrimary: textFor(chosen.onPrimary, primary, !derived),
		onSecondary,
		accentOnBase: contrast(primary, secondary) >= 3 ? primary : onSecondary,
		dark: isDarkSurface(secondary),
	};
};

/** Text in three strengths (main, softer, disabled) from one text color. */
export const textShades = (on: string) => ({
	primary: on,
	secondary: withAlpha(on, 0.72),
	disabled: withAlpha(on, 0.4),
});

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

/** A project's look, worked out for an app that draws it itself (the native
 *  app): the web app's MUI theme holds the same values. */
export interface Look extends Colors {
	/** Text on the Base (onSecondary), the name the native app reads. */
	onBackdrop: string;
	/** The Base color, under the name of the Card color it replaced
	 *  (2026-12-04), which the native app's listen screen still reads. */
	background: string;
	/** Text on the Base in three strengths: main, softer, disabled. */
	text: { primary: string; secondary: string; disabled: string };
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

/** The saved palette over the defaults; text colors only when set. */
export const chosenPalette = (saved: Partial<Palette> | undefined): Palette => ({
	primary: saved?.primary || DEFAULT_THEME.primary,
	secondary: saved?.secondary || DEFAULT_THEME.secondary,
	onPrimary: saved?.onPrimary || null,
	onSecondary: saved?.onSecondary || null,
});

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
	const c = colorsFor(chosenPalette(theme?.palette), mode);
	const style = pickStyle(theme?.style);
	return {
		...c,
		onBackdrop: c.onSecondary,
		background: c.secondary,
		text: textShades(c.onSecondary),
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
