// Colors in config can name a theme role instead of a hex value, so map
// defaults follow the project's branding (server docs/015):
//
//   "accent" | "base" | "text"            the color itself
//   "accent/25"                           the same at 25% opacity
//
// "text" is the text on the Base color, the light outlines on the map with
// the default colors. The names from before 2026-12-04 still work in saved
// config: "brand" is the Accent, "backdrop" the Base, and "card" (the Card
// color, gone) the text on the Base, which it was by default.
//
// Anything else — a hex color an author typed into ui_config_json — is left
// as it is, so every default stays editable. Roles are turned into hex once,
// where the project's config is merged (ServerConfigProvider), from the
// colors in use (light or dark); everything downstream only ever sees colors.
import { DEFAULT_THEME } from './defaults';
import { contrastTextOn } from './palette';

export interface RolePalette {
	primary?: string;
	secondary?: string;
	onSecondary?: string | null;
}

type Role = 'primary' | 'secondary' | 'onSecondary';
const ROLE_KEYS: Record<string, Role> = {
	accent: 'primary',
	base: 'secondary',
	text: 'onSecondary',
	brand: 'primary',
	backdrop: 'secondary',
	card: 'onSecondary',
};
const ROLE = /^(accent|base|text|brand|backdrop|card)(?:\/(\d{1,3}))?$/;

const toSixDigits = (hex: string) =>
	hex.replace(/^#([a-f\d])([a-f\d])([a-f\d])$/i, '#$1$1$2$2$3$3').slice(0, 7);

const roleHex = (role: Role, palette: RolePalette): string => {
	if (role === 'onSecondary') {
		return palette.onSecondary || contrastTextOn(palette.secondary || DEFAULT_THEME.secondary);
	}
	return palette[role] || DEFAULT_THEME[role];
};

/** A role name as a hex color (#RRGGBB, or #RRGGBBAA with an opacity). */
export function resolveRole(value: string, palette: RolePalette = {}): string {
	const m = ROLE.exec(value.trim());
	if (!m) return value;
	const hex = toSixDigits(roleHex(ROLE_KEYS[m[1]], palette));
	if (m[2] === undefined) return hex;
	const pct = Math.max(0, Math.min(100, parseInt(m[2], 10)));
	return hex + Math.round((pct / 100) * 255).toString(16).padStart(2, '0');
}

/** A deep copy of `value` with every role name turned into a hex color. */
export function resolveRoleColors<T>(value: T, palette: RolePalette = {}): T {
	if (typeof value === 'string') return resolveRole(value, palette) as unknown as T;
	if (Array.isArray(value)) return value.map((v) => resolveRoleColors(v, palette)) as unknown as T;
	if (value && typeof value === 'object') {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value)) out[k] = resolveRoleColors(v, palette);
		return out as T;
	}
	return value;
}
