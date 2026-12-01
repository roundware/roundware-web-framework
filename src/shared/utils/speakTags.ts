import type { ITag, ITagGroup } from '../../types';

/**
 * Whether this project asks participants to tag their uploads.
 *
 * Three components redirect between the speak steps — TagSelectForm,
 * LocationSelectForm and useCreateRecording — and each has to agree on whether
 * a tag step exists. When they disagree they bounce the participant back and
 * forth forever: TagSelectForm skipping an empty step forward while
 * LocationSelectForm sends them back to fill it in. That loop is why this is a
 * shared helper rather than a condition repeated in three places.
 *
 * Note `uiConfig.speak` is *undefined* rather than empty for a project with no
 * speak groups, because the framework's fetchUIConfig only creates a mode's
 * array once a group for it exists. Checking truthiness alone is not enough.
 */
export function hasSpeakTagGroups(roundware: unknown): boolean {
	const speak = (roundware as { uiConfig?: { speak?: unknown } } | undefined)?.uiConfig?.speak;
	return Array.isArray(speak) && speak.length > 0;
}

/**
 * Whether the framework has finished connecting.
 *
 * The placeholder Roundware the provider starts with has no project and an
 * empty uiConfig, which is indistinguishable from a real project that has no
 * speak groups. Redirect decisions must wait for this or they fire on the
 * placeholder and stick.
 */
export function isRoundwareConnected(roundware: unknown): boolean {
	return Boolean((roundware as { project?: unknown } | undefined)?.project);
}

/**
 * A question's answers for the answers so far. One that depends on an earlier
 * answer (a UI item's parent_id, set in Filters & Menus) shows only once that
 * answer is chosen — Age range "Child", then only the kids' questions. A
 * parent that isn't in an earlier question (the questions reordered) is no
 * condition: the answer shows, rather than a question nobody can reach.
 */
export const shownFor = (groups: ITagGroup[], index: number, chosen: number[]): ITag[] => {
	const earlier = new Set(groups.slice(0, index).flatMap((g) => g.display_items.map((i) => i.id)));
	return (groups[index]?.display_items ?? []).filter(
		(i) => i.parent_id == null || !earlier.has(i.parent_id) || chosen.includes(i.parent_id)
	);
};

/** Chosen answers whose earlier answer is no longer chosen are dropped, and
 *  theirs in turn: switching from Child to Adult unpicks a kid's question. */
export const pruned = (groups: ITagGroup[], chosen: number[]): number[] => {
	let cur = chosen;
	for (;;) {
		const now = cur;
		const next = now.filter((id) => {
			const index = groups.findIndex((g) => g.display_items.some((i) => i.id === id));
			return index < 0 || shownFor(groups, index, now).some((i) => i.id === id);
		});
		if (next.length === cur.length) return next;
		cur = next;
	}
};
