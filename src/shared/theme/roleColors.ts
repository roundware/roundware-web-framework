// Colors in config can name a theme role instead of a hex value, so map
// defaults follow the project's branding (server docs/015):
//
//   "brand" | "backdrop" | "card"         the color itself
//   "brand/25"                            the same at 25% opacity
//
// Anything else — a hex color an author typed into ui_config_json — is left
// as it is, so every default stays editable. Roles are turned into hex once,
// where the project's config is merged (ServerConfigProvider); everything
// downstream only ever sees colors.
import { DEFAULT_THEME } from './defaults';

export interface RolePalette {
	primary?: string;
	secondary?: string;
	background?: string;
}

const ROLE_KEYS = { brand: 'primary', backdrop: 'secondary', card: 'background' } as const;
const ROLE = /^(brand|backdrop|card)(?:\/(\d{1,3}))?$/;

const toSixDigits = (hex: string) =>
	hex.replace(/^#([a-f\d])([a-f\d])([a-f\d])$/i, '#$1$1$2$2$3$3').slice(0, 7);

/** A role name as a hex color (#RRGGBB, or #RRGGBBAA with an opacity). */
export function resolveRole(value: string, palette: RolePalette = {}): string {
	const m = ROLE.exec(value.trim());
	if (!m) return value;
	const key = ROLE_KEYS[m[1] as keyof typeof ROLE_KEYS];
	const hex = toSixDigits(palette[key] || DEFAULT_THEME[key]);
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
