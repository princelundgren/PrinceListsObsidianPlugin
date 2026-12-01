import { describe, expect, test } from 'vitest';
import { placePopover, type Box } from '../../src/core/popover-place';

// A pane from 0 to 500 down and 0 to 800 across, and buttons 300 to 330 down, ending at 700 across.
const BOUNDS: Box = { top: 0, right: 800, bottom: 500, left: 0 };
const ANCHOR: Box = { top: 300, right: 700, bottom: 330, left: 400 };

describe('placePopover: which side', () => {
	test('goes above the anchor, its bottom on the anchor\'s top, when it fits there', () => {
		expect(placePopover(ANCHOR, { width: 200, height: 250 }, BOUNDS, 'right')).toEqual({ top: 50, left: 500, maxHeight: null });
	});

	test('goes above when it fits exactly', () => {
		expect(placePopover(ANCHOR, { width: 200, height: 300 }, BOUNDS, 'right').top).toBe(0);
	});

	test('goes below the anchor when above has no room and below has', () => {
		const anchor = { ...ANCHOR, top: 100, bottom: 130 };
		expect(placePopover(anchor, { width: 200, height: 250 }, BOUNDS, 'right')).toEqual({ top: 130, left: 500, maxHeight: null });
	});

	test('goes below when it fits there exactly', () => {
		const anchor = { ...ANCHOR, top: 100, bottom: 130 };
		expect(placePopover(anchor, { width: 200, height: 370 }, BOUNDS, 'right').top).toBe(130);
	});
});

describe('placePopover: an anchor reaching past the bounds', () => {
	test('stays above the bounds\' bottom when the anchor reaches under it', () => {
		const anchor = { ...ANCHOR, top: 480, bottom: 510 };
		expect(placePopover(anchor, { width: 200, height: 100 }, { ...BOUNDS, bottom: 450 }, 'right').top).toBe(350);
	});

	test('stays below the bounds\' top when the anchor reaches over it', () => {
		const anchor = { ...ANCHOR, top: 20, bottom: 50 };
		expect(placePopover(anchor, { width: 200, height: 100 }, { ...BOUNDS, top: 40 }, 'right').top).toBe(50);
		expect(placePopover({ ...anchor, bottom: 30 }, { width: 200, height: 100 }, { ...BOUNDS, top: 40 }, 'right').top).toBe(40);
	});

	test('meets the bounds\' bottom edge when the anchor is wholly below them', () => {
		const anchor = { ...ANCHOR, top: 600, bottom: 630 };
		expect(placePopover(anchor, { width: 200, height: 100 }, BOUNDS, 'right').top).toBe(400);
	});

	test('meets the bounds\' top edge when the anchor is wholly above them', () => {
		const anchor = { ...ANCHOR, top: -100, bottom: -70 };
		expect(placePopover(anchor, { width: 200, height: 100 }, BOUNDS, 'right').top).toBe(0);
	});
});

describe('placePopover: neither side has room', () => {
	test('sits at the top of the bounds, over the anchor, when there is more room above', () => {
		expect(placePopover(ANCHOR, { width: 200, height: 400 }, BOUNDS, 'right')).toEqual({ top: 0, left: 500, maxHeight: null });
	});

	test('sits at the bottom of the bounds, over the anchor, when there is more room below', () => {
		const anchor = { ...ANCHOR, top: 150, bottom: 180 };
		expect(placePopover(anchor, { width: 200, height: 400 }, BOUNDS, 'right')).toEqual({ top: 100, left: 500, maxHeight: null });
	});

	test('sits at the top of the bounds when there is as much room above as below', () => {
		const anchor = { ...ANCHOR, top: 235, bottom: 265 };
		expect(placePopover(anchor, { width: 200, height: 300 }, BOUNDS, 'right').top).toBe(0);
	});

	test('fills the bounds\' height and scrolls when it is taller than them', () => {
		expect(placePopover(ANCHOR, { width: 200, height: 600 }, BOUNDS, 'right')).toEqual({ top: 0, left: 500, maxHeight: 500 });
	});

	test('keeps to bounds that don\'t start at the window\'s top', () => {
		const bounds = { ...BOUNDS, top: 40, bottom: 480 };
		expect(placePopover(ANCHOR, { width: 200, height: 400 }, bounds, 'right').top).toBe(40);
		expect(placePopover(ANCHOR, { width: 200, height: 600 }, bounds, 'right')).toEqual({ top: 40, left: 500, maxHeight: 440 });
	});
});

describe('placePopover: across', () => {
	test('lines its left edge up with the anchor\'s when the end is on the left', () => {
		expect(placePopover(ANCHOR, { width: 200, height: 250 }, BOUNDS, 'left').left).toBe(400);
	});

	test('moves left to stay inside the bounds', () => {
		const anchor = { ...ANCHOR, left: 700, right: 900 };
		expect(placePopover(anchor, { width: 200, height: 250 }, BOUNDS, 'left').left).toBe(600);
	});

	test('moves right to stay inside the bounds', () => {
		const anchor = { ...ANCHOR, left: 0, right: 100 };
		expect(placePopover(anchor, { width: 200, height: 250 }, BOUNDS, 'right').left).toBe(0);
	});

	test('starts at the bounds\' left when it is wider than them', () => {
		expect(placePopover(ANCHOR, { width: 900, height: 250 }, BOUNDS, 'right').left).toBe(0);
	});
});
