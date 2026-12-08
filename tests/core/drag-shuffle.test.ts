import { describe, expect, test } from 'vitest';
import type { ShownRow } from '../../src/core/drop';
import { carriedLinesFor, computeInsertShuffle, computeShuffle, hitBoxesFor, type ShuffleBox } from '../../src/core/drag-shuffle';

const row = (line: number, kind: ShownRow['kind'], top: number, bottom: number): ShuffleBox => ({
	line,
	kind,
	left: 0,
	right: 300,
	top,
	bottom,
	horizontal: false,
	grid: null,
});

const tile = (line: number, grid: number, left: number, top: number, size = 100): ShuffleBox => ({
	line,
	kind: 'item',
	left,
	right: left + size,
	top,
	bottom: top + size,
	horizontal: true,
	grid,
});

describe('carriedLinesFor', () => {
	const shown: ShownRow[] = [
		{ line: 0, kind: 'heading' },
		{ line: 1, kind: 'item' },
		{ line: 2, kind: 'text' },
		{ line: 4, kind: 'heading' },
		{ line: 5, kind: 'item' },
		{ line: 6, kind: 'item' },
	];

	test('single item or text carries only itself', () => {
		expect(carriedLinesFor(shown, 1, 'item', null)).toEqual([1]);
		expect(carriedLinesFor(shown, 2, 'text', null)).toEqual([2]);
	});

	test('single heading carries itself and every shown row in its section', () => {
		expect(carriedLinesFor(shown, 0, 'heading', null)).toEqual([0, 1, 2]);
		expect(carriedLinesFor(shown, 4, 'heading', null)).toEqual([4, 5, 6]);
	});

	test('selection carries all selected rows plus the section of any selected heading', () => {
		expect(carriedLinesFor(shown, 1, 'item', [5])).toEqual([1, 5]);
		expect(carriedLinesFor(shown, 0, 'heading', [6])).toEqual([0, 1, 2, 6]);
		expect(carriedLinesFor(shown, 6, 'item', [0])).toEqual([0, 1, 2, 6]);
	});
});

describe('computeShuffle in 1D vertical lists', () => {
	test('returns empty shifts and no landing when dropTarget is null', () => {
		const boxes = [row(0, 'item', 0, 40), row(1, 'item', 40, 80)];
		expect(computeShuffle(boxes, 0, [0], null)).toEqual({ shifts: [], landing: null, showLine: false, slot: null });
	});

	test('shifts intervening rows up by lifted height when dragging down, even with variable heights', () => {
		const boxes = [
			row(0, 'item', 0, 40),
			row(1, 'item', 40, 80),
			row(2, 'item', 80, 150),
			row(3, 'item', 150, 190),
		];
		const plan = computeShuffle(boxes, 1, [1], { line: 2, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.landing).toEqual({ dx: 0, dy: 70 });
		expect(plan.slot).toEqual({ left: 0, top: 110, width: 300, height: 40, tile: false });
		expect(plan.shifts).toEqual([{ line: 2, dx: 0, dy: -40 }]);
	});

	test('shifts intervening rows down when dragging up to the top', () => {
		const boxes = [
			row(0, 'item', 0, 40),
			row(1, 'item', 40, 80),
			row(2, 'item', 80, 120),
		];
		const plan = computeShuffle(boxes, 1, [1], { line: 0, above: true });
		expect(plan.showLine).toBe(false);
		expect(plan.landing).toEqual({ dx: 0, dy: -40 });
		expect(plan.shifts).toEqual([{ line: 0, dx: 0, dy: 40 }]);
	});

	test('preserves heading top margin when dragging an item above a heading', () => {
		const boxes = [
			row(0, 'item', 0, 40),
			row(1, 'heading', 56, 86),
			row(2, 'item', 86, 126),
			row(3, 'item', 126, 166),
		];
		const plan = computeShuffle(boxes, 2, [2], { line: 0, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.landing).toEqual({ dx: 0, dy: -46 });
		expect(plan.shifts).toEqual([{ line: 1, dx: 0, dy: 40 }]);
	});

	test('preserves heading bottom margin when dragging the top item under a heading down', () => {
		// Heading has 4px margin-bottom before its first item (30 -> 34).
		const boxes = [
			row(0, 'heading', 0, 30),
			row(1, 'item', 34, 74),
			row(2, 'item', 74, 114),
			row(3, 'item', 114, 154),
		];
		const plan = computeShuffle(boxes, 1, [1], { line: 2, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([{ line: 2, dx: 0, dy: -40 }]);
		expect(plan.landing).toEqual({ dx: 0, dy: 40 });
	});

	test('preserves heading bottom margin when dragging the top item under a heading above the heading', () => {
		const boxes = [
			row(0, 'item', 0, 40),
			row(1, 'heading', 56, 86),
			row(2, 'item', 90, 130),
			row(3, 'item', 130, 170),
		];
		const plan = computeShuffle(boxes, 2, [2], { line: 0, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([{ line: 1, dx: 0, dy: 40 }]);
		expect(plan.landing).toEqual({ dx: 0, dy: -50 });
	});

	test('collapses carried section rows when dragging a heading to the end', () => {
		const boxes = [
			row(0, 'heading', 0, 30),
			row(1, 'item', 30, 70),
			row(2, 'item', 70, 110),
			row(3, 'heading', 126, 156),
			row(4, 'item', 156, 196),
		];
		const plan = computeShuffle(boxes, 0, [0, 1, 2], { line: 4, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([
			{ line: 3, dx: 0, dy: -126 },
			{ line: 4, dx: 0, dy: -126 },
		]);
		expect(plan.landing).toEqual({ dx: 0, dy: 70 });
	});

	test('collapses scattered selected rows into one landing gap when dragging a multi-selection', () => {
		const boxes = [
			row(0, 'item', 0, 40),
			row(1, 'item', 40, 80),
			row(2, 'item', 80, 120),
			row(3, 'item', 120, 160),
			row(4, 'item', 160, 200),
		];
		const plan = computeShuffle(boxes, 1, [1, 3], { line: 4, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([
			{ line: 2, dx: 0, dy: -40 },
			{ line: 4, dx: 0, dy: -80 },
		]);
		expect(plan.landing).toEqual({ dx: 0, dy: 80 });
	});
});

describe('computeShuffle in 2D gallery grids', () => {
	test('shuffles tiles in 2D coordinates within the same gallery grid', () => {
		// 2x2 grid: 0 (0,0), 1 (110,0), 2 (0,110), 3 (110,110)
		const boxes = [
			tile(0, 0, 0, 0),
			tile(1, 0, 110, 0),
			tile(2, 0, 0, 110),
			tile(3, 0, 110, 110),
		];
		// Drag tile 0 after tile 2 -> new order [1, 2, 0, 3]
		const plan = computeShuffle(boxes, 0, [0], { line: 2, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.landing).toEqual({ dx: 0, dy: 110 });
		expect(plan.slot).toEqual({ left: 0, top: 110, width: 100, height: 100, tile: true });
		expect(plan.shifts).toEqual([
			{ line: 1, dx: -110, dy: 0 },
			{ line: 2, dx: 110, dy: -110 },
		]);
	});

	test('shuffles tiles across different gallery grids and adjusts section vertical offsets when row counts change', () => {
		// 2-column gallery:
		// Section 1: H0 (0..30), Grid 0 has 3 tiles (2 rows: y=34 and y=144, rowStep=110)
		// Section 2: H4 (260..290), Grid 1 has 1 tile (1 row: y=294)
		const boxes = [
			row(0, 'heading', 0, 30),
			tile(1, 0, 0, 34),
			tile(2, 0, 110, 34),
			tile(3, 0, 0, 144),
			row(4, 'heading', 260, 290),
			tile(5, 1, 0, 294),
		];
		// Drag tile 1 from Grid 0 to before tile 5 in Grid 1:
		// Grid 0 shrinks from 3 tiles (2 rows) to 2 tiles (1 row) -> dy = -110 for Section 2.
		// Grid 1 grows from 1 tile (1 row) to 2 tiles (1 row) -> tile 5 moves right to col 1 (x=110, y=294-110=184).
		const plan = computeShuffle(boxes, 1, [1], { line: 5, above: true });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([
			{ line: 2, dx: -110, dy: 0 },
			{ line: 3, dx: 110, dy: -110 },
			{ line: 4, dx: 0, dy: -110 },
			{ line: 5, dx: 110, dy: -110 },
		]);
		expect(plan.landing).toEqual({ dx: 0, dy: 150 });
	});

	test('opens a tile slot under an empty heading when dragging a gallery tile into an empty section', () => {
		const boxes = [
			row(0, 'heading', 0, 30),
			tile(1, 0, 0, 34),
			tile(2, 0, 110, 34),
			row(3, 'heading', 150, 180),
		];
		const plan = computeShuffle(boxes, 1, [1], { line: 3, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([{ line: 2, dx: -110, dy: 0 }]);
		expect(plan.slot).toEqual({ left: 0, top: 188, width: 100, height: 100, tile: true });
	});

	test('shuffles multi-selected gallery tiles into a single landing slot', () => {
		const boxes = [
			tile(0, 0, 0, 0),
			tile(1, 0, 110, 0),
			tile(2, 0, 0, 110),
			tile(3, 0, 110, 110),
		];
		// Drag tiles [0, 1] after tile 3 -> kept [2, 3], slot at index 2 (0, 110).
		const plan = computeShuffle(boxes, 0, [0, 1], { line: 3, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([
			{ line: 2, dx: 0, dy: -110 },
			{ line: 3, dx: 0, dy: -110 },
		]);
		expect(plan.slot).toEqual({ left: 0, top: 110, width: 100, height: 100, tile: true });
	});

	test('shuffles whole gallery section bands and returns a full-width slot when dragging a heading', () => {
		const boxes = [
			row(0, 'heading', 0, 30),
			tile(1, 0, 0, 34),
			tile(2, 0, 110, 34),
			row(3, 'heading', 150, 180),
			tile(4, 1, 0, 184),
		];
		const plan = computeShuffle(boxes, 0, [0, 1, 2], { line: 4, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([
			{ line: 3, dx: 0, dy: -150 },
			{ line: 4, dx: 0, dy: -150 },
		]);
		expect(plan.slot).toEqual({ left: 0, top: 142, width: 300, height: 30, tile: false });
	});

	test('splits a gallery grid when dragging an existing text row into the middle of the grid', () => {
		const boxes = [
			row(0, 'heading', 0, 30),
			tile(1, 0, 0, 34),
			tile(2, 0, 110, 34),
			tile(3, 0, 220, 34),
			row(4, 'text', 150, 180),
		];
		const plan = computeShuffle(boxes, 4, [4], { line: 1, above: false });
		expect(plan.slot).toEqual({ left: 0, top: 142, width: 300, height: 30, tile: false });
		expect(plan.shifts).toEqual([
			{ line: 2, dx: -110, dy: 146 },
			{ line: 3, dx: -110, dy: 146 },
		]);
	});

	test('uses a full-width band slot and keeps origin hit slot for mixed heading and tile multi-select', () => {
		const boxes = [
			row(0, 'heading', 0, 30),
			tile(1, 0, 0, 34),
			row(2, 'heading', 150, 180),
			tile(3, 1, 110, 184),
		];
		// Dragging tile 3 with heading 0 carried: tile 3 is sole tile in grid 1.
		const plan = computeShuffle(boxes, 3, [0, 1, 3], { line: 2, above: true });
		expect(plan.slot).toEqual({ left: 0, top: 0, width: 300, height: 30, tile: false });
		expect(plan.landing).toEqual({ dx: -110, dy: -184 });

		const hit = hitBoxesFor(boxes, 3, [0, 1, 3]);
		expect(hit.map((box) => box.line)).toEqual([2]);
	});

	test('compacts partial gallery grid bands and shifts following sections in hitBoxesFor', () => {
		const boxes = [
			row(0, 'heading', 0, 30),
			tile(1, 0, 0, 34),
			tile(2, 0, 110, 34),
			tile(3, 0, 0, 144),
			row(4, 'heading', 260, 290),
		];
		// Carrying heading 0 and tile 1 leaves [tile 2, tile 3] in 1 compacted row, shifting heading 4 up by 110px.
		const hit = hitBoxesFor(boxes, 0, [0, 1]);
		expect(hit.map(({ line, left, top, bottom }) => ({ line, left, top, bottom }))).toEqual([
			{ line: 2, left: 0, top: 34, bottom: 134 },
			{ line: 3, left: 110, top: 34, bottom: 134 },
			{ line: 4, left: 0, top: 150, bottom: 180 },
		]);
	});

	test('collapses carried text rows and aligns hit boxes when dragging a tile in a partial grid', () => {
		const boxes = [
			row(0, 'heading', 0, 30),
			row(1, 'text', 38, 68),
			tile(2, 0, 0, 76),
			tile(3, 0, 110, 76),
			row(4, 'heading', 192, 222),
		];
		// Dragging tile 2 with carried text 1 routes through band shuffle, collapsing text 1's gap.
		const plan = computeShuffle(boxes, 2, [1, 2], { line: 4, above: false });
		expect(plan.slot).toEqual({ left: 0, top: 192, width: 300, height: 30, tile: false });

		const hit = hitBoxesFor(boxes, 2, [1, 2]);
		// Grid 0 splits around dragged tile 2: trailing tile 3 starts below the 30px band slot + 8px gap.
		expect(hit.map(({ line, top, bottom }) => ({ line, top, bottom }))).toEqual([
			{ line: 0, top: 0, bottom: 30 },
			{ line: 3, top: 76, bottom: 176 },
			{ line: 4, top: 192, bottom: 222 },
		]);
	});
});

describe('hitBoxesFor', () => {
	test('excludes carried lines and compacts vertical coordinates around the lifted slot', () => {
		const boxes = [
			row(0, 'item', 0, 40),
			row(1, 'item', 40, 80),
			row(2, 'item', 80, 120),
			row(3, 'item', 120, 160),
		];
		const hit = hitBoxesFor(boxes, 1, [1, 2]);
		expect(hit.map(({ line, top, bottom }) => ({ line, top, bottom }))).toEqual([
			{ line: 0, top: 0, bottom: 40 },
			{ line: 3, top: 80, bottom: 120 },
		]);
	});

	test('excludes carried tiles and compacts remaining gallery tiles into shifted 2D grid coordinates', () => {
		const boxes = [
			tile(0, 0, 0, 0),
			tile(1, 0, 110, 0),
			tile(2, 0, 220, 0),
			tile(3, 0, 330, 0),
			tile(4, 0, 0, 110),
			tile(5, 0, 110, 110),
		];
		// Dragging [0, 1] from 0 keeps slot 0 for dragged and compacts [2, 3, 4, 5] into slots 1..4.
		const hit = hitBoxesFor(boxes, 0, [0, 1]);
		expect(hit.map(({ line, left, top }) => ({ line, left, top }))).toEqual([
			{ line: 2, left: 110, top: 0 },
			{ line: 3, left: 220, top: 0 },
			{ line: 4, left: 330, top: 0 },
			{ line: 5, left: 0, top: 110 },
		]);
	});
});

describe('computeInsertShuffle', () => {
	test('shifts rows from the insertion gap downward and returns a landing slot in a 1D list', () => {
		const boxes = [
			row(0, 'heading', 0, 30),
			row(1, 'item', 34, 74),
			row(2, 'item', 74, 114),
		];
		const plan = computeInsertShuffle(boxes, 'item', { line: 1, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([{ line: 2, dx: 0, dy: 40 }]);
		expect(plan.slot).toEqual({ left: 0, top: 74, width: 300, height: 40, tile: false });
	});

	test('returns a landing slot below the last row when inserting at the very end of a 1D list', () => {
		const boxes = [row(0, 'item', 0, 40), row(1, 'item', 40, 80)];
		const plan = computeInsertShuffle(boxes, 'item', { line: 1, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([]);
		expect(plan.slot).toEqual({ left: 0, top: 80, width: 300, height: 40, tile: false });
	});

	test('shifts gallery tiles forward in 2D, pushes lower sections, and returns a tile-sized landing slot', () => {
		const boxes = [
			row(0, 'heading', 0, 30),
			tile(1, 0, 0, 34),
			tile(2, 0, 110, 34),
			row(3, 'heading', 150, 180),
		];
		const plan = computeInsertShuffle(boxes, 'item', { line: 2, above: true });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([
			{ line: 2, dx: -110, dy: 110 },
			{ line: 3, dx: 0, dy: 110 },
		]);
		expect(plan.slot).toEqual({ left: 110, top: 34, width: 100, height: 100, tile: true });
	});

	test('returns a tile-sized landing slot in the next grid cell when inserting after the last tile', () => {
		const boxes = [tile(0, 0, 0, 0), tile(1, 0, 110, 0)];
		const plan = computeInsertShuffle(boxes, 'item', { line: 1, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([]);
		expect(plan.slot).toEqual({ left: 0, top: 110, width: 100, height: 100, tile: true });
	});

	test('opens a tile slot under an empty heading when inserting an item in gallery view', () => {
		const boxes = [row(0, 'heading', 0, 30), tile(1, 0, 0, 34), row(2, 'heading', 150, 180)];
		const plan = computeInsertShuffle(boxes, 'item', { line: 2, above: false });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([]);
		expect(plan.slot).toEqual({ left: 0, top: 188, width: 100, height: 100, tile: true });
	});

	test('opens a full-width slot when inserting a heading or text in gallery view', () => {
		const boxes = [row(0, 'heading', 0, 30), tile(1, 0, 0, 34), tile(2, 0, 110, 34)];
		const plan = computeInsertShuffle(boxes, 'heading', { line: 0, above: true });
		expect(plan.showLine).toBe(false);
		expect(plan.shifts).toEqual([
			{ line: 0, dx: 0, dy: 38 },
			{ line: 1, dx: 0, dy: 38 },
			{ line: 2, dx: 0, dy: 38 },
		]);
		expect(plan.slot).toEqual({ left: 0, top: 0, width: 300, height: 30, tile: false });
	});

	test('respects resolved gridCols on sparse gallery sections so a 3rd tile stays on row 1', () => {
		const boxes = [
			row(0, 'heading', 0, 30),
			{ ...tile(1, 0, 0, 34), gridCols: 3, gridColGap: 10 },
			{ ...tile(2, 0, 110, 34), gridCols: 3, gridColGap: 10 },
			row(3, 'heading', 150, 180),
		];
		const plan = computeInsertShuffle(boxes, 'item', { line: 2, above: false });
		expect(plan.shifts).toEqual([]);
		expect(plan.slot).toEqual({ left: 220, top: 34, width: 100, height: 100, tile: true });
	});

	test('splits a gallery row cleanly below the slot when inserting a heading mid-row', () => {
		const boxes = [tile(0, 0, 0, 34), tile(1, 0, 110, 34)];
		const plan = computeInsertShuffle(boxes, 'heading', { line: 1, above: true });
		expect(plan.showLine).toBe(false);
		expect(plan.slot).toEqual({ left: 0, top: 142, width: 210, height: 36, tile: false });
		expect(plan.shifts).toEqual([{ line: 1, dx: -110, dy: 152 }]);
	});
});
