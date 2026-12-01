/**
 * A project's own versions of the app's wording, in the visit's language
 * (branding.wording from /config/: {"listen:playButton": "…"}), laid over
 * the catalogue — so a project can adjust any built-in string, or supply all
 * of them for a language the app doesn't ship. `i18n` is the app's i18next
 * instance.
 */
export function applyProjectWording(
	i18n: { addResource(lng: string, ns: string, key: string, value: string): unknown },
	code: string | undefined,
	wording: Record<string, string> | undefined
): void {
	if (!code || !wording) return;
	for (const [fullKey, text] of Object.entries(wording)) {
		const at = fullKey.indexOf(':');
		if (at < 0 || !text) continue;
		i18n.addResource(code, fullKey.slice(0, at), fullKey.slice(at + 1), text);
	}
}
