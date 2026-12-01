import type { ITagGroup } from '../../types';

/** Where a Listen filter's chosen tags are kept in selectedTags: its UI
 *  group's id. Its name comes from its tag category, so two filters of one
 *  category shared a name, and choosing in one chose in both. The name is
 *  the fallback for a framework without ids. */
export const filterKey = (group: ITagGroup): string => String(group.id ?? group.group_short_name ?? '');
