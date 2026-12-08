import { describe, expect, it } from 'vitest';
import { overGrid, type GridBox } from '../../src/core/touch-drag';

const GRID: GridBox[] = [
	{ line: 1, left: 0, right: 600, top: 0, bottom: 40, horizontal: false },
	{ line: 2, left: 0, right: 190, top: 50, bottom: 250, horizontal: true },
	{ line: 3, left: 205, right: 395, top: 50, bottom: 250, horizontal: true },
	{ line: 4, left: 410, right: 600, top: 50, bottom: 250, horizontal: true },
	{ line: 5, left: 0, right: 190, top: 265, bottom: 465, horizontal: true },
];

describe('overGrid', () => {
	it('uses horizontal midpoint for gallery tiles in any column', () => {
		expect(overGrid(GRID, 220, 150)).toEqual({ line: 3, below: false });
		expect(overGrid(GRID, 350, 150)).toEqual({ line: 3, below: true });
		expect(overGrid(GRID, 550, 150)).toEqual({ line: 4, below: true });
	});

	it('uses vertical midpoint for full-width headings/texts', () => {
		expect(overGrid(GRID, 450, 10)).toEqual({ line: 1, below: false });
		expect(overGrid(GRID, 50, 30)).toEqual({ line: 1, below: true });
	});

	it('falls back to the nearest tile in the visual row when over a gap or past a partial row', () => {
		expect(overGrid(GRID, 195, 150)).toEqual({ line: 2, below: true });
		expect(overGrid(GRID, 198, 150)).toEqual({ line: 3, below: false });
		expect(overGrid(GRID, 450, 350)).toEqual({ line: 5, below: true });
	});

	it('returns below the last box when past the bottom of the grid', () => {
		expect(overGrid(GRID, 100, 600)).toEqual({ line: 5, below: true });
		expect(overGrid([], 100, 100)).toBeNull();
	});
});
