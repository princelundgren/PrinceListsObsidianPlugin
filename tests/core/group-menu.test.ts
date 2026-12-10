import { describe, expect, test } from 'vitest';
import type { ShownRow } from '../../src/core/drop';
import type { GroupState } from '../../src/core/group-edits';
import { barButtons, changeMessage, groupEntries, placesBelow, tagChangeMessage } from '../../src/core/group-menu';

const NONE: GroupState = {
	items: 0,
	headings: 0,
	anyUnticked: false,
	anyTicked: false,
	anyUnstarred: false,
	anyStarred: false,
	anyDated: false,
	anyTimed: false,
};
const MIXED: GroupState = { ...NONE, items: 3, anyUnticked: true, anyTicked: true, anyUnstarred: true, anyStarred: true, anyDated: true };

describe('groupEntries', () => {
	test('shows every entry for a mixed selection of items, in the menu order', () => {
		expect(groupEntries(MIXED, true, undefined, true)).toEqual([
			'move',
			'moveList',
			'tick',
			'untick',
			'tag',
			'addStar',
			'removeStar',
			'today',
			'tomorrow',
			'pickDate',
			'removeDate',
			'newItem',
			'newText',
			'newHeading',
			'cut',
			'copy',
			'paste',
			'duplicate',
			'share',
			'delete',
		]);
	});

	test('shows only the entries that change something', () => {
		const state = { ...NONE, items: 2, anyUnticked: true, anyStarred: true };
		expect(groupEntries(state, true)).toEqual(['move', 'tick', 'tag', 'removeStar', 'today', 'tomorrow', 'pickDate', 'newItem', 'newText', 'newHeading', 'cut', 'copy', 'paste', 'duplicate', 'share', 'delete']);
	});

	test('hides Move to heading, Move to list, Cut, Copy and Duplicate while a heading is selected, keeping Paste and Share', () => {
		const entries = groupEntries({ ...MIXED, headings: 1 }, true, undefined, true);
		expect(entries).not.toContain('move');
		expect(entries).not.toContain('moveList');
		expect(entries).not.toContain('cut');
		expect(entries).not.toContain('copy');
		expect(entries).not.toContain('duplicate');
		expect(entries).toContain('paste');
		expect(entries).toContain('share');
	});

	test('hides Move to heading in a list without headings, keeping Move to list when other lists exist', () => {
		expect(groupEntries(MIXED, false, undefined, true)).not.toContain('move');
		expect(groupEntries(MIXED, false, undefined, true)).toContain('moveList');
		expect(groupEntries(MIXED, false, undefined, false)).not.toContain('moveList');
	});

	test('offers only Tag…, the new entries, Paste, Share and Delete for a selection of headings', () => {
		expect(groupEntries({ ...NONE, headings: 2 }, true)).toEqual(['tag', 'newItem', 'newText', 'newHeading', 'paste', 'share', 'delete']);
	});

	test('keeps to one group of entries when asked', () => {
		expect(groupEntries(MIXED, true, 'date')).toEqual(['today', 'tomorrow', 'pickDate', 'removeDate']);
		expect(groupEntries({ ...MIXED, anyTimed: true }, true, 'date')).toEqual(['today', 'tomorrow', 'pickDate', 'removeDate', 'removeTime']);
		expect(groupEntries(MIXED, true, 'more')).toEqual(['tick', 'untick', 'tag', 'addStar', 'removeStar', 'newItem', 'newText', 'newHeading', 'cut', 'copy', 'paste', 'duplicate', 'share']);
		expect(groupEntries({ ...NONE, headings: 2 }, true, 'more')).toEqual(['tag', 'newItem', 'newText', 'newHeading', 'paste', 'share']);
		expect(groupEntries({ ...NONE, headings: 2 }, true, 'date')).toEqual([]);
	});

	test('enables Move to bar button when either Move to heading or Move to list is available', () => {
		expect(barButtons(MIXED, false, true).move).toBe(true);
		expect(barButtons(MIXED, false, false).move).toBe(false);
		expect(barButtons({ ...MIXED, headings: 1 }, true, true).move).toBe(false);
	});
});

describe('placesBelow', () => {
	const shown: ShownRow[] = [
		{ kind: 'item', line: 3 },
		{ kind: 'heading', line: 4 },
		{ kind: 'untouched', line: 5 },
		{ kind: 'item', line: 7 },
	];

	test('puts a new item and a new text right after a selected item, and a new heading after it', () => {
		expect(placesBelow(shown, [7, 3])).toEqual({ item: { after: 7 }, text: { afterItem: 7 }, heading: { afterItem: 7 } });
	});

	test('puts a new item and a new text first under a selected heading, and a new heading after its section', () => {
		expect(placesBelow(shown, [4])).toEqual({ item: { firstUnder: 4 }, text: { underHeading: 4 }, heading: { afterSection: 4 } });
	});

	test('goes by the last selected row in list order, a heading after an item too', () => {
		expect(placesBelow(shown, [4, 3])).toEqual({ item: { firstUnder: 4 }, text: { underHeading: 4 }, heading: { afterSection: 4 } });
	});

	test('finds no place when no selected row is shown', () => {
		expect(placesBelow(shown, [5, 9])).toBeNull();
	});

	test('passes over a text on a selected line, which can\'t be selected', () => {
		expect(placesBelow([...shown, { kind: 'text', line: 9 }], [3, 9])).toEqual({ item: { after: 3 }, text: { afterItem: 3 }, heading: { afterItem: 3 } });
	});
});

describe('barButtons', () => {
	test('enables every button for a mixed selection of items in a list with headings', () => {
		expect(barButtons(MIXED, true)).toEqual({ move: true, date: true, more: true, delete: true });
	});

	test('enables only More and Delete for a selection of headings', () => {
		expect(barButtons({ ...NONE, headings: 2 }, true)).toEqual({ move: false, date: false, more: true, delete: true });
	});

	test('disables Move to while a heading is selected', () => {
		expect(barButtons({ ...MIXED, headings: 1 }, true).move).toBe(false);
	});

	test('disables Move to in a list without headings', () => {
		expect(barButtons(MIXED, false).move).toBe(false);
	});

	test('enables Date and More for one item, whatever it holds', () => {
		const ticked = { ...NONE, items: 1, anyTicked: true, anyUnstarred: true };
		expect(barButtons(ticked, true)).toEqual({ move: true, date: true, more: true, delete: true });
	});
});

describe('changeMessage', () => {
	test('names what changed on how many items', () => {
		expect(changeMessage('tick', { changed: 3, skipped: 0 })).toBe('3 items ticked.');
		expect(changeMessage('untick', { changed: 3, skipped: 0 })).toBe('3 items unticked.');
		expect(changeMessage('addStar', { changed: 2, skipped: 0 })).toBe('2 items starred.');
		expect(changeMessage('removeStar', { changed: 2, skipped: 0 })).toBe('Star removed from 2 items.');
		expect(changeMessage('setDate', { changed: 4, skipped: 0 })).toBe('Date set on 4 items.');
		expect(changeMessage('setTime', { changed: 4, skipped: 0 })).toBe('Time set on 4 items.');
		expect(changeMessage('removeDate', { changed: 4, skipped: 0 })).toBe('Date removed from 4 items.');
		expect(changeMessage('removeTime', { changed: 4, skipped: 0 })).toBe('Time removed from 4 items.');
	});

	test('counts one item in the singular', () => {
		expect(changeMessage('tick', { changed: 1, skipped: 0 })).toBe('1 item ticked.');
		expect(changeMessage('removeStar', { changed: 1, skipped: 0 })).toBe('Star removed from 1 item.');
	});

	test("adds the items a tick skipped because they can't repeat", () => {
		expect(changeMessage('tick', { changed: 3, skipped: 1 })).toBe("3 items ticked. 1 item that can't repeat skipped.");
		expect(changeMessage('tick', { changed: 3, skipped: 2 })).toBe("3 items ticked. 2 items that can't repeat skipped.");
	});

	test('adds the repeats removed with Remove date (#664)', () => {
		expect(changeMessage('removeDate', { changed: 2, skipped: 0, repeatsRemoved: 1 })).toBe('Date removed from 2 items. 1 repeat removed with it.');
		expect(changeMessage('removeDate', { changed: 2, skipped: 0, repeatsRemoved: 2 })).toBe('Date removed from 2 items. 2 repeats removed with it.');
		expect(changeMessage('removeDate', { changed: 2, skipped: 0, repeatsRemoved: 0 })).toBe('Date removed from 2 items.');
	});
});

test('names the tag and how many items the write changed', () => {
	expect(tagChangeMessage('addTag', 'pantry', 3, 0)).toBe('#pantry added to 3 items.');
	expect(tagChangeMessage('removeTag', 'pantry', 5, 0)).toBe('#pantry removed from 5 items.');
	expect(tagChangeMessage('addTag', 'pantry', 1, 0)).toBe('#pantry added to 1 item.');
});

test('tagChangeMessage counts the headings it changed', () => {
	expect(tagChangeMessage('addTag', 'work', 2, 1)).toBe('#work added to 2 items and 1 heading.');
	expect(tagChangeMessage('removeTag', 'work', 0, 2)).toBe('#work removed from 2 headings.');
});
