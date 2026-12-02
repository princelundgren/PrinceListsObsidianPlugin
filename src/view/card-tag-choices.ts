import { carriedTags, inheritedFor } from '../core/inherited-tags';
import { itemTags } from '../core/item-tags';
import { tagChoices, type TagChoice } from '../core/tag-choices';
import type { PrinceListView } from './list-view';
import { stripTagOrder } from './tag-suggest';

/** The tags the open card's tag choices leave out: its item's own and inherited ones, read as the line is now. */
export function cardTagsToLeaveOut(view: PrinceListView): readonly string[] {
	if (view.selected === null) return [];
	const { lines, model, inherited } = view.parse();
	return carriedTags(itemTags(lines[view.selected]?.text ?? '').tags, inheritedFor(model, inherited, view.selected));
}

/** What to offer the open card's item for `typed`: the list's other tags that contain it, and the typed tag as new. */
export function cardTagChoices(view: PrinceListView, typed: string): TagChoice[] {
	return tagChoices(stripTagOrder(view), cardTagsToLeaveOut(view), typed);
}
