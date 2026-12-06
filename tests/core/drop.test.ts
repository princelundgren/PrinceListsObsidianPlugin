import { describe, expect, test } from 'vitest';
import { dropAt, groupDropAt, moveFromDrawn, newHeadingDropAt, newItemDropAt, newTextDropAt, sectionDropAt, textDropAt, type ShownRow } from '../../src/core/drop';
import { ListEditing } from '../../src/core/editing';
import { planRemoval } from '../../src/core/empty-item';
import { splitLines } from '../../src/core/lines';
import { planItemInsert, planItemMove, type ItemPlace } from '../../src/core/list-actions';
import { contentStartOf } from './edit-helpers';

const heading = (line: number): ShownRow => ({ kind: 'heading', line });
const item = (line: number): ShownRow => ({ kind: 'item', line });
const untouched = (line: number): ShownRow => ({ kind: 'untouched', line });
const text = (line: number): ShownRow => ({ kind: 'text', line });
const upper = (line: number) => ({ line, below: false });
const lower = (line: number) => ({ line, below: true });

describe('dropAt', () => {
	// a and b first in the list, then c and d under H.
	const shown = [item(2), item(3), heading(4), item(5), item(6)];

	test('in the lower half of an item, the drop line goes under it, and the item follows it', () => {
		expect(dropAt(shown, 5, lower(2))).toEqual({ place: { after: 2 }, line: 2, above: false });
		expect(dropAt(shown, 2, lower(6))).toEqual({ place: { after: 6 }, line: 6, above: false });
	});
	test('in the upper half of an item, the drop line goes under the row above it', () => {
		expect(dropAt(shown, 5, upper(3))).toEqual({ place: { after: 2 }, line: 2, above: false });
		expect(dropAt(shown, 2, upper(5))).toEqual({ place: { firstUnder: 4 }, line: 4, above: false });
	});
	test('in the lower half of a heading, the item goes first under it', () => {
		expect(dropAt(shown, 2, lower(4))).toEqual({ place: { firstUnder: 4 }, line: 4, above: false });
	});
	test('in the upper half of a heading, the item goes after the last item above it', () => {
		expect(dropAt(shown, 5, upper(4))).toEqual({ place: { after: 3 }, line: 3, above: false });
	});
	test('at the top of the list, the item goes first, with the drop line above the first row', () => {
		expect(dropAt(shown, 5, upper(2))).toEqual({ place: 'first', line: 2, above: true });
		expect(dropAt([heading(0), item(1), heading(2), item(3)], 3, upper(0))).toEqual({ place: 'first', line: 0, above: true });
	});
	test('a heading without items takes the drop line in the upper half of the heading after it', () => {
		const empty = [heading(0), heading(1), item(2)];
		expect(dropAt(empty, 2, upper(1))).toEqual({ place: { firstUnder: 0 }, line: 0, above: false });
	});
	test('untouched rows are passed over: the drop line goes under the item or heading above them', () => {
		const withText = [heading(0), item(1), untouched(3), item(6), heading(8), item(9)];
		expect(dropAt(withText, 9, upper(3))).toEqual({ place: { after: 1 }, line: 1, above: false });
		expect(dropAt(withText, 9, lower(3))).toEqual({ place: { after: 1 }, line: 1, above: false });
		expect(dropAt([heading(0), untouched(1), item(3)], 3, upper(1))).toBeNull();
	});
	test('a text is a row the item lands beside: under it below the text, under the item above it above the text', () => {
		// a and b, the text Sep, then c and d.
		const withSep = [item(0), item(1), text(3), item(5), item(6)];
		expect(dropAt(withSep, 6, upper(3))).toEqual({ place: { after: 1 }, line: 1, above: false });
		expect(dropAt(withSep, 0, lower(3))).toEqual({ place: { afterText: 3 }, line: 3, above: false });
		expect(dropAt(withSep, 5, lower(3))).toBeNull();
	});
	test('under a heading with a text first, the item goes above the text', () => {
		expect(dropAt([heading(0), text(1), item(3)], 3, lower(0))).toEqual({ place: { beforeText: 1 }, line: 0, above: false });
		expect(dropAt([heading(0), untouched(1), text(3), item(5)], 5, lower(0))).toEqual({
			place: { beforeText: 3 },
			line: 0,
			above: false,
		});
	});
	test('at the top of a list whose first item is hidden, the drop line goes above the untouched row first shown', () => {
		expect(dropAt([untouched(3), item(5), heading(7), item(8)], 8, upper(3))).toEqual({ place: 'first', line: 3, above: true });
	});
	test('no drop where the item already shows: on itself, under the row above it, or past untouched rows to it', () => {
		for (const over of [upper(5), lower(5), upper(6), lower(4)]) expect(dropAt(shown, 5, over)).toBeNull();
		expect(dropAt(shown, 2, upper(2))).toBeNull();
		expect(dropAt(shown, 2, upper(3))).toBeNull();
		const withText = [item(0), untouched(2), item(4)];
		expect(dropAt(withText, 4, lower(2))).toBeNull();
		expect(dropAt(withText, 4, lower(0))).toBeNull();
	});
	test('a hidden row between the item and the one above it changes nothing: that drop is no drop', () => {
		// The done item on line 1 is hidden, so b shows right under a.
		expect(dropAt([item(0), item(2)], 2, lower(0))).toBeNull();
	});
	test("null over a line that isn't shown, or for an item that isn't", () => {
		expect(dropAt(shown, 5, lower(9))).toBeNull();
		expect(dropAt(shown, 9, lower(2))).toBeNull();
	});
});

describe('sectionDropAt', () => {
	// Items before any heading, then sections 2 and 4, and text at the end.
	const shown = [item(1), heading(2), item(3), heading(4), item(5), untouched(6)];

	test('the section goes before the first heading at or after the gap', () => {
		expect(sectionDropAt(shown, 4, upper(2))).toEqual({ before: 2, line: 2, above: true });
		expect(sectionDropAt(shown, 4, lower(1))).toEqual({ before: 2, line: 2, above: true });
	});
	test('never above the items before the first heading', () => {
		expect(sectionDropAt(shown, 4, upper(1))).toEqual({ before: 2, line: 2, above: true });
	});
	test('past the last heading, the section goes to the end, with the line under the last row', () => {
		expect(sectionDropAt(shown, 2, lower(6))).toEqual({ before: null, line: 6, above: false });
	});
	test('a drop where the section already is gives null', () => {
		expect(sectionDropAt(shown, 2, upper(4))).toBeNull();
		expect(sectionDropAt(shown, 2, lower(3))).toBeNull();
		expect(sectionDropAt(shown, 2, upper(2))).toBeNull();
		expect(sectionDropAt(shown, 4, upper(3))).toBeNull();
		expect(sectionDropAt(shown, 4, lower(5))).toBeNull();
	});
});

describe('moveFromDrawn', () => {
	// a and b first in the list, then c and d under H.
	const drawn = [item(2), item(3), heading(4), item(5), item(6)];

	test('with every row on the line it was drawn on, the move is the drop as aimed', () => {
		expect(moveFromDrawn(drawn, [2, 3, 4, 5, 6], 5, { after: 2 })).toEqual({ from: 5, to: { after: 2 } });
		expect(moveFromDrawn(drawn, [2, 3, 4, 5, 6], 2, { firstUnder: 4 })).toEqual({ from: 2, to: { firstUnder: 4 } });
		expect(moveFromDrawn(drawn, [2, 3, 4, 5, 6], 5, 'first')).toEqual({ from: 5, to: 'first' });
	});
	test('the dragged row and the place follow their lines to where they are now', () => {
		expect(moveFromDrawn(drawn, [1, 2, 3, 4, 5], 5, { after: 2 })).toEqual({ from: 4, to: { after: 1 } });
		expect(moveFromDrawn(drawn, [1, 2, 3, 4, 5], 2, { firstUnder: 4 })).toEqual({ from: 1, to: { firstUnder: 3 } });
	});
	test('a place after a row that went goes after the nearest row above it that is still there', () => {
		expect(moveFromDrawn(drawn, [2, null, 3, 4, 5], 6, { after: 3 })).toEqual({ from: 5, to: { after: 2 } });
		expect(moveFromDrawn(drawn, [2, 3, 4, null, 5], 6, { after: 5 })).toEqual({ from: 5, to: { firstUnder: 4 } });
		expect(moveFromDrawn(drawn, [null, 2, 3, 4, 5], 5, { after: 2 })).toEqual({ from: 4, to: 'first' });
	});
	test("a place beside a text follows the text's line, keeping its side, or is null once the text went", () => {
		const withSep = [heading(0), text(1), item(3), item(4)];
		expect(moveFromDrawn(withSep, [0, 2, 4, 5], 4, { beforeText: 1 })).toEqual({ from: 5, to: { beforeText: 2 } });
		expect(moveFromDrawn(withSep, [0, 2, 4, 5], 3, { afterText: 1 })).toEqual({ from: 4, to: { afterText: 2 } });
		expect(moveFromDrawn(withSep, [0, null, 3, 4], 4, { afterText: 1 })).toBeNull();
	});
	test('null when the dragged row went, or the dragged row or the place is on a line not drawn', () => {
		expect(moveFromDrawn(drawn, [2, 3, 4, null, 6], 5, { after: 2 })).toBeNull();
		expect(moveFromDrawn(drawn, [2, 3, 4, 5, 6], 9, { after: 2 })).toBeNull();
		expect(moveFromDrawn(drawn, [2, 3, 4, 5, 6], 5, { after: 9 })).toBeNull();
	});
});

// A list block's drag, in its order: the lift tracks every drawn row's line, then the save of the
// closed field runs, removing the empty new item it added, while the block keeps the rows as drawn.
describe('a drag in a list block', () => {
	const start = (text: string) => contentStartOf(splitLines(text));
	const titles = (text: string) => splitLines(text).slice(3).map((line) => line.text.slice(6));
	const groceries = '---\nprincelists: true\n---\n- [ ] Milk\n- [ ] Eggs\n- [ ] Bread\n';

	// Draws the items after an insert of an empty item at `newAt`, when given, then lifts the item drawn
	// on `lifted` and removes the empty item. Returns the titles after the drop's move, or null for none.
	function dragAfterNewItem(newAt: ItemPlace | null, lifted: number, over: { line: number; below: boolean }): string[] | null {
		const editing = new ListEditing(start);
		editing.text = groceries;
		const insert = newAt === null ? null : planItemInsert(groceries, start(groceries), newAt);
		if (insert) editing.applyOwn(insert.next, insert.edit);
		const drawn: ShownRow[] = titles(editing.text).map((_, i) => item(i + 3));
		const tracked = drawn.map((row) => editing.track(row.line));
		if (insert) {
			const removal = planRemoval(editing.text, start(editing.text), insert.line, insert.inserted);
			if (removal) editing.applyOwn(removal.next, removal.edit);
		}
		const drop = dropAt(drawn, lifted, over);
		const move = drop && moveFromDrawn(drawn, tracked.map((row) => row.line), lifted, drop.place);
		const moved = move && planItemMove(editing.text, start(editing.text), move.from, move.to);
		return moved ? titles(moved.next) : null;
	}

	test('a new item first, then Bread dropped on the upper half of Milk: Bread goes before Milk', () => {
		expect(dragAfterNewItem('first', 6, upper(4))).toEqual(['Bread', 'Milk', 'Eggs']);
	});
	test('a new item first, then Bread dropped on the lower half of Milk: Bread goes between Milk and Eggs', () => {
		expect(dragAfterNewItem('first', 6, lower(4))).toEqual(['Milk', 'Bread', 'Eggs']);
	});
	test('a new item after Eggs, then Milk dropped below it, on the lower half of Bread: Milk goes last', () => {
		expect(dragAfterNewItem({ after: 4 }, 3, lower(6))).toEqual(['Eggs', 'Bread', 'Milk']);
	});
	test('with no field open, the drop lands where it always did', () => {
		expect(dragAfterNewItem(null, 5, upper(3))).toEqual(['Bread', 'Milk', 'Eggs']);
		expect(dragAfterNewItem(null, 5, lower(3))).toEqual(['Milk', 'Bread', 'Eggs']);
		expect(dragAfterNewItem(null, 3, lower(5))).toEqual(['Eggs', 'Bread', 'Milk']);
	});
});

describe('groupDropAt', () => {
	const shown = [item(3), heading(4), item(5), heading(6), item(7)];

	test('aims items past the moving rows', () => {
		expect(groupDropAt(shown, [3, 7], lower(5))).toEqual({ place: { after: 5 }, line: 5, above: false });
	});
	test('aims first under a heading', () => {
		expect(groupDropAt(shown, [5, 7], lower(4))).toEqual({ place: { firstUnder: 4 }, line: 4, above: false });
	});
	test('skips an untouched row as an item drop does', () => {
		expect(groupDropAt([item(3), untouched(4), item(5)], [5], lower(4))).toEqual({ place: { after: 3 }, line: 3, above: false });
	});
	test('aims below a text as a single item does', () => {
		const withSep = [item(0), item(1), text(3), item(5), item(6)];
		expect(groupDropAt(withSep, [0, 6], lower(3))).toEqual({ place: { afterText: 3 }, line: 3, above: false });
	});
	test('aims a selection with a heading as a section', () => {
		expect(groupDropAt(shown, [3, 6], upper(4))).toEqual({ place: { beforeSection: 4 }, line: 4, above: true });
	});
	test('aims a section to the end under the last row', () => {
		expect(groupDropAt(shown, [4], lower(7))).toEqual({ place: { beforeSection: null }, line: 7, above: false });
	});
	test('gives null over a moving row or a row not shown', () => {
		expect(groupDropAt(shown, [3, 5], upper(5))).toBeNull();
		expect(groupDropAt(shown, [3, 5], lower(9))).toBeNull();
	});
});

describe('newItemDropAt', () => {
	// a first in the list, then b and c under H, with an untouched block between them.
	const shown = [item(2), heading(3), item(4), untouched(5), item(6)];

	test('goes after the item above the gap, as a dragged item does', () => {
		expect(newItemDropAt(shown, lower(2))).toEqual({ place: { after: 2 }, line: 2, above: false });
		expect(newItemDropAt(shown, lower(6))).toEqual({ place: { after: 6 }, line: 6, above: false });
	});
	test('goes first under a heading', () => {
		expect(newItemDropAt(shown, lower(3))).toEqual({ place: { firstUnder: 3 }, line: 3, above: false });
	});
	test('passes over an untouched block to the item above it', () => {
		expect(newItemDropAt(shown, upper(6))).toEqual({ place: { after: 4 }, line: 4, above: false });
	});
	test('goes below a text, among the texts of a section with no items', () => {
		expect(newItemDropAt([heading(0), text(1), text(3)], lower(1))).toEqual({ place: { afterText: 1 }, line: 1, above: false });
	});
	test('goes first in the list above the first row', () => {
		expect(newItemDropAt(shown, upper(2))).toEqual({ place: 'first', line: 2, above: true });
	});
	test('aims next to an item, where a dragged item would stay put', () => {
		expect(newItemDropAt(shown, upper(4))).toEqual({ place: { firstUnder: 3 }, line: 3, above: false });
	});
	test('gives null over a row not shown, or over no row', () => {
		expect(newItemDropAt(shown, lower(9))).toBeNull();
		expect(newItemDropAt(shown, null)).toBeNull();
	});
	test('goes first in a list that shows no rows, with no drop line', () => {
		expect(newItemDropAt([], null)).toEqual({ place: 'first', line: null, above: true });
	});
});

describe('textDropAt', () => {
	const shown = [item(0), text(2), item(4)];

	test('below an item, the text follows it', () => {
		expect(textDropAt(shown, 2, lower(4))).toEqual({ place: { afterItem: 4 }, line: 4, above: false });
	});
	test('never above the first item before any heading, where a paragraph joins the list note', () => {
		expect(textDropAt(shown, 2, upper(0))).toBeNull();
	});
	test('where it already is, nothing', () => {
		expect(textDropAt(shown, 2, lower(0))).toBeNull();
		expect(textDropAt(shown, 2, upper(4))).toBeNull();
		expect(textDropAt(shown, 2, lower(2))).toBeNull();
	});
	test('under a heading, directly under it; below another text, after it', () => {
		const rows = [item(0), heading(2), item(3), text(5), text(7)];
		expect(textDropAt(rows, 7, upper(3))).toEqual({ place: { underHeading: 2 }, line: 2, above: false });
		expect(textDropAt(rows, 5, lower(7))).toEqual({ place: { afterText: 7 }, line: 7, above: false });
	});
	test("content the plugin leaves alone between doesn't count, as for an item", () => {
		expect(textDropAt([item(0), untouched(2), item(4), text(6)], 6, lower(2))).toEqual({ place: { afterItem: 0 }, line: 0, above: false });
	});
});

describe('newTextDropAt', () => {
	const shown = [item(0), heading(2), item(3), text(5)];

	test('aims after an item, under a heading, or after a text', () => {
		expect(newTextDropAt(shown, lower(0))).toEqual({ place: { afterItem: 0 }, line: 0, above: false });
		expect(newTextDropAt(shown, upper(3))).toEqual({ place: { underHeading: 2 }, line: 2, above: false });
		expect(newTextDropAt(shown, lower(5))).toEqual({ place: { afterText: 5 }, line: 5, above: false });
	});
	test('returns null above the first item before any heading or in an empty list', () => {
		expect(newTextDropAt(shown, upper(0))).toBeNull();
		expect(newTextDropAt([], null)).toBeNull();
	});
});

describe('newHeadingDropAt', () => {
	const shown = [item(0), heading(2), item(3), text(5), heading(7)];

	test('aims at first above the first row, after an item or text, and under an expanded heading', () => {
		expect(newHeadingDropAt(shown, upper(0))).toEqual({ place: 'first', line: 0, above: true });
		expect(newHeadingDropAt(shown, lower(0))).toEqual({ place: { afterItem: 0 }, line: 0, above: false });
		expect(newHeadingDropAt(shown, upper(3))).toEqual({ place: { underHeading: 2 }, line: 2, above: false });
		expect(newHeadingDropAt(shown, lower(5))).toEqual({ place: { afterText: 5 }, line: 5, above: false });
	});
	test('aims afterSection below a heading with no shown rows under it', () => {
		expect(newHeadingDropAt(shown, lower(7))).toEqual({ place: { afterSection: 7 }, line: 7, above: false });
		expect(newHeadingDropAt([heading(0), heading(2)], lower(0))).toEqual({ place: { afterSection: 0 }, line: 0, above: false });
	});
	test('aims at top above a leading heading so hidden loose items stay outside it', () => {
		expect(newHeadingDropAt([heading(2), item(3)], upper(2))).toEqual({ place: 'top', line: 2, above: true });
	});
	test('goes to top in a list that shows no rows, with no drop line', () => {
		expect(newHeadingDropAt([], null)).toEqual({ place: 'top', line: null, above: true });
	});
});
