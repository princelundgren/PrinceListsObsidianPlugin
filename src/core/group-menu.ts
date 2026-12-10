import type { ShownRow } from './drop';
import { countPhrase, type GroupState, type PlannedGroupChange } from './group-edits';
import type { HeadingPlace, ItemPlace } from './list-actions';
import type { TextPlace } from './text-actions';

/** An entry of the selection's menu. */
export type GroupEntry = 'move' | 'moveList' | 'tick' | 'untick' | 'tag' | 'addStar' | 'removeStar' | 'today' | 'tomorrow' | 'pickDate' | 'removeDate' | 'removeTime' | 'newItem' | 'newText' | 'newHeading' | 'cut' | 'copy' | 'paste' | 'duplicate' | 'share' | 'delete';

/** The entries the bar's Date and More buttons each show in a menu. */
export type EntryGroup = 'date' | 'more';

/** What a tick, star or date entry changed, for its Undo message. */
export type GroupChange = 'tick' | 'untick' | 'addStar' | 'removeStar' | 'setDate' | 'setTime' | 'removeDate' | 'removeTime';

const ENTRY_GROUPS: Record<EntryGroup, readonly GroupEntry[]> = {
	date: ['today', 'tomorrow', 'pickDate', 'removeDate', 'removeTime'],
	more: ['tick', 'untick', 'tag', 'addStar', 'removeStar', 'newItem', 'newText', 'newHeading', 'cut', 'copy', 'paste', 'duplicate', 'share'],
};

/**
 * The entries for a selection that holds `state`, in the menu's order, or only `only`'s group of them.
 * An entry with nothing to change hides. Move, Move to list, Cut, Copy and Duplicate show only while
 * no heading is selected; Paste and Share stay available when headings are selected.
 */
export function groupEntries(state: GroupState, listHasHeadings: boolean, only?: EntryGroup, hasOtherLists = false): GroupEntry[] {
	const itemsOnly = state.items > 0 && state.headings === 0;
	const shows: Record<GroupEntry, boolean> = {
		move: listHasHeadings && itemsOnly,
		moveList: hasOtherLists && itemsOnly,
		tick: state.anyUnticked,
		untick: state.anyTicked,
		tag: state.items + state.headings > 0,
		addStar: state.anyUnstarred,
		removeStar: state.anyStarred,
		today: state.items > 0,
		tomorrow: state.items > 0,
		pickDate: state.items > 0,
		removeDate: state.anyDated,
		removeTime: state.anyTimed,
		newItem: state.items + state.headings > 0,
		newText: state.items + state.headings > 0,
		newHeading: state.items + state.headings > 0,
		cut: itemsOnly,
		copy: itemsOnly,
		paste: state.items + state.headings > 0,
		duplicate: itemsOnly,
		share: state.items + state.headings > 0,
		delete: state.items + state.headings > 0,
	};
	const order = only ? ENTRY_GROUPS[only] : (Object.keys(shows) as GroupEntry[]);
	return order.filter((entry) => shows[entry]);
}

/** A button of the bar that acts on the selection. */
export type BarButton = 'move' | EntryGroup | 'delete';

/**
 * Whether each of the bar's buttons has something to act on for a selection that holds `state`:
 * Move to while Move to heading… or Move to list… shows, Date and More while any entry of their menu
 * does, and Delete while anything is selected.
 */
export function barButtons(state: GroupState, listHasHeadings: boolean, hasOtherLists = false): Record<BarButton, boolean> {
	const entries = groupEntries(state, listHasHeadings, undefined, hasOtherLists);
	const showsAny = (group: EntryGroup): boolean => ENTRY_GROUPS[group].some((entry) => entries.includes(entry));
	return {
		move: entries.includes('move') || entries.includes('moveList'),
		date: showsAny('date'),
		more: showsAny('more'),
		delete: entries.includes('delete'),
	};
}

/** Where a new item, a new text and a new heading go below the selection. */
export interface PlacesBelow {
	item: ItemPlace;
	text: TextPlace;
	heading: HeadingPlace;
}

/**
 * Where New item below, Cmd+Enter, New text below and New heading below add, under the last of the
 * `selected` lines among the `shown` rows, in list order: an item or a text right after a selected item
 * and a heading after it, or an item or a text first under a selected heading and a heading after its
 * section. Null when no selected row is shown.
 */
export function placesBelow(shown: readonly ShownRow[], selected: readonly number[]): PlacesBelow | null {
	const lines = new Set(selected);
	const row = shown.filter((row) => (row.kind === 'item' || row.kind === 'heading') && lines.has(row.line)).pop();
	if (!row) return null;
	if (row.kind === 'item') return { item: { after: row.line }, text: { afterItem: row.line }, heading: { afterItem: row.line } };
	return { item: { firstUnder: row.line }, text: { underHeading: row.line }, heading: { afterSection: row.line } };
}

/**
 * The Undo message for `change` on `written.changed` items, naming items a tick skipped because
 * they can't repeat, or repeats removed alongside their date.
 */
export function changeMessage(change: GroupChange, written: Pick<PlannedGroupChange, 'changed' | 'skipped' | 'repeatsRemoved'>): string {
	const items = countPhrase(written.changed, 0);
	const said = {
		tick: `${items} ticked.`,
		untick: `${items} unticked.`,
		addStar: `${items} starred.`,
		removeStar: `Star removed from ${items}.`,
		setDate: `Date set on ${items}.`,
		setTime: `Time set on ${items}.`,
		removeDate: `Date removed from ${items}.`,
		removeTime: `Time removed from ${items}.`,
	}[change];
	if (written.skipped > 0) {
		return `${said} ${written.skipped} ${written.skipped === 1 ? 'item' : 'items'} that can't repeat skipped.`;
	}
	const repeats = written.repeatsRemoved ?? 0;
	if (repeats > 0) {
		return `${said} ${repeats} ${repeats === 1 ? 'repeat' : 'repeats'} removed with it.`;
	}
	return said;
}

/** What a tag entry changed, for its Undo message. */
export type TagChange = 'addTag' | 'removeTag';

/** The Undo message for `change` of `tag` on the `items` and `headings` the write touched. */
export function tagChangeMessage(change: TagChange, tag: string, items: number, headings: number): string {
	const rows = countPhrase(items, headings);
	return change === 'addTag' ? `#${tag} added to ${rows}.` : `#${tag} removed from ${rows}.`;
}
