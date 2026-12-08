import { describe, expect, it } from 'vitest';
import type { ShownRow } from '../../src/core/drop';
import { keyboardStepDrop } from '../../src/core/keyboard-move';

const rows: ShownRow[] = [
	{ line: 2, kind: 'item' },
	{ line: 3, kind: 'item' },
	{ line: 5, kind: 'heading' },
	{ line: 6, kind: 'item' },
	{ line: 8, kind: 'text' },
	{ line: 10, kind: 'heading' },
	{ line: 11, kind: 'item' },
];

describe('keyboardStepDrop', () => {
	it('moves an item up and down by one shown step, including across headings', () => {
		const up = keyboardStepDrop(rows, 3, [], -1);
		expect(up).toEqual({ item: { place: 'first', line: 2, above: true } });

		const acrossUp = keyboardStepDrop(rows, 6, [], -1);
		expect(acrossUp).toEqual({ item: { place: { after: 3 }, line: 3, above: false } });

		const acrossDown = keyboardStepDrop(rows, 3, [], 1);
		expect(acrossDown).toEqual({ item: { place: { firstUnder: 5 }, line: 5, above: false } });

		expect(keyboardStepDrop(rows, 2, [], -1)).toBeNull();
		expect(keyboardStepDrop(rows, 11, [], 1)).toBeNull();
	});

	it('moves a text block up and down by one shown step, stopping before the first item above any heading', () => {
		const up = keyboardStepDrop(rows, 8, [], -1);
		expect(up).toEqual({ text: { place: { underHeading: 5 }, line: 5, above: false } });

		const down = keyboardStepDrop(rows, 8, [], 1);
		expect(down).toEqual({ text: { place: { underHeading: 10 }, line: 10, above: false } });

		const topText: ShownRow[] = [
			{ line: 2, kind: 'item' },
			{ line: 4, kind: 'text' },
		];
		expect(keyboardStepDrop(topText, 4, [], -1)).toBeNull();
	});

	it('moves a heading section above the previous heading or below the next section', () => {
		const up = keyboardStepDrop(rows, 10, [], -1);
		expect(up).toEqual({ section: { before: 5, line: 5, above: true } });

		const down = keyboardStepDrop(rows, 5, [], 1);
		expect(down).toEqual({ section: { before: null, line: 11, above: false } });

		expect(keyboardStepDrop(rows, 5, [], -1)).toBeNull();
		expect(keyboardStepDrop(rows, 10, [], 1)).toBeNull();
	});

	it('moves a multi-row selection one step up or down', () => {
		const up = keyboardStepDrop(rows, 6, [3, 6], -1);
		expect(up && 'group' in up).toBe(true);
		if (up && 'group' in up) {
			expect(up.rows).toEqual([3, 6]);
			expect(up.group.place).toBe('first');
		}

		const down = keyboardStepDrop(rows, 3, [2, 3], 1);
		expect(down && 'group' in down).toBe(true);
		if (down && 'group' in down) {
			expect(down.rows).toEqual([2, 3]);
			expect(down.group.place).toEqual({ firstUnder: 5 });
		}

		// Selected heading + its item moves up past a section that has items and text.
		const headingUp = keyboardStepDrop(rows, 10, [10, 11], -1);
		expect(headingUp && 'group' in headingUp).toBe(true);
		if (headingUp && 'group' in headingUp) {
			expect(headingUp.rows).toEqual([10, 11]);
			expect(headingUp.group.place).toEqual({ beforeSection: 5 });
		}

		// Selected heading + its item moves down past the next section.
		const headingDown = keyboardStepDrop(rows, 5, [5, 6], 1);
		expect(headingDown && 'group' in headingDown).toBe(true);
		if (headingDown && 'group' in headingDown) {
			expect(headingDown.rows).toEqual([5, 6]);
			expect(headingDown.group.place).toEqual({ beforeSection: null });
		}
	});

	it('steps a non-heading selection past adjacent untouched rows', () => {
		const withUntouched: ShownRow[] = [
			{ line: 2, kind: 'item' },
			{ line: 3, kind: 'untouched' },
			{ line: 4, kind: 'item' },
		];
		const down = keyboardStepDrop(withUntouched, 2, [2], 1);
		expect(down && 'group' in down).toBe(true);
		if (down && 'group' in down) {
			expect(down.group.place).toEqual({ after: 4 });
		}
		const up = keyboardStepDrop(withUntouched, 4, [4], -1);
		expect(up && 'group' in up).toBe(true);
		if (up && 'group' in up) {
			expect(up.group.place).toBe('first');
		}
	});

	it('returns null when the active line is not shown', () => {
		expect(keyboardStepDrop(rows, 99, [], 1)).toBeNull();
	});

	it('moves a heading selected with an item in a later section by one section (#661)', () => {
		const sample: ShownRow[] = [
			{ line: 3, kind: 'heading' }, // ## Top
			{ line: 4, kind: 'item' }, // - [x] item 0
			{ line: 6, kind: 'heading' }, // ## H1
			{ line: 8, kind: 'item' }, // - [ ] item 2
			{ line: 10, kind: 'heading' }, // ## H3
		];
		const down = keyboardStepDrop(sample, 3, [3, 8], 1);
		expect(down && 'group' in down).toBe(true);
		if (down && 'group' in down) {
			expect(down.group.place).toEqual({ beforeSection: 10 });
		}
		expect(keyboardStepDrop(sample, 3, [3, 8], -1)).toBeNull();

		// Symmetric: an earlier section's item selected with a later heading moves up one section.
		const up = keyboardStepDrop(sample, 10, [4, 10], -1);
		expect(up && 'group' in up).toBe(true);
		if (up && 'group' in up) {
			expect(up.group.place).toEqual({ beforeSection: 6 });
		}
		expect(keyboardStepDrop(sample, 10, [4, 10], 1)).toBeNull();
	});
});
