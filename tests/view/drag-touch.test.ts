// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HOLD_MS } from '../../src/core/touch-drag';
import type { RowDragHost } from '../../src/view/drag-host';
import { stubReducedMotion } from './reduced-motion';

const DROP = { line: 1, place: 'after' };
const { aimCarried } = vi.hoisted(() => ({ aimCarried: vi.fn() }));

vi.mock('../../src/view/render-list', () => ({
	DRAGGING_CLASS: 'princelists-dragging',
	forgetDrawn: () => {},
	HEADING_CLASS: 'princelists-heading',
	ITEM_CLASS: 'princelists-item',
	LINE_ATTR: 'data-princelists-line',
	lineOf: (el: Element) => (el.hasAttribute('data-princelists-line') ? Number(el.getAttribute('data-princelists-line')) : null),
	TEXT_CLASS: 'princelists-text',
}));
vi.mock('../../src/view/card', () => ({ CARD_CLASS: 'princelists-card' }));
vi.mock('../../src/view/collapse', () => ({ COLLAPSE_CLASS: 'princelists-collapse' }));
// The lift runs its callback at once, as liftInPlace does when nothing above the row moves.
vi.mock('../../src/view/drag-host', () => ({ carry: () => null, COUNT_ATTR: 'data-count', liftInPlace: (_scroll: unknown, _row: unknown, before: () => void) => before() }));
vi.mock('../../src/view/move', () => ({ aimCarried, markDrop: () => null, shownRows: () => [] }));

const { enableTouchDrag } = await import('../../src/view/drag-touch');

const cleanups: Array<() => void> = [];
let restoreMotion: (() => void) | null = null;

beforeEach(() => {
	vi.useFakeTimers();
	aimCarried.mockReset().mockReturnValue(DROP);
	restoreMotion = stubReducedMotion(true);
});
afterEach(() => {
	try {
		for (const cb of cleanups.splice(0)) cb();
	} finally {
		vi.useRealTimers();
		document.body.replaceChildren();
		restoreMotion?.();
		restoreMotion = null;
	}
});

// An item on line 0 and a text on line 2, in a list where a hold selects the row it lands on, as in the view.
function setUp() {
	const rowsEl = document.body.appendChild(document.createElement('div'));
	const row = (cls: string, line: number) => {
		const el = rowsEl.appendChild(document.createElement('div'));
		el.classList.add(cls);
		el.setAttribute('data-princelists-line', String(line));
		return el;
	};
	const host = {
		component: {
			registerDomEvent: (el: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions) => {
				el.addEventListener(type, listener, options);
				cleanups.push(() => el.removeEventListener(type, listener, options));
			},
			register: (cb: () => void) => cleanups.push(cb),
		},
		rowsEl,
		liftScrollEl: null,
		dragsHeadings: true,
		swallowNextClick: false,
		selectsOnHold: true,
		beforeLift: () => {},
		selectHold: vi.fn(),
		endSelection: () => {},
		drop: vi.fn(),
		track: (line: number | null) => ({ line }),
		untrack: () => {},
	};
	enableTouchDrag(host as unknown as RowDragHost);
	return { host, rowsEl, item: row('princelists-item', 0), heading: row('princelists-heading', 1), text: row('princelists-text', 2) };
}

const touch = (el: HTMLElement, type: string, y: number) =>
	el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 0, clientY: y }));

const pointer = (target: EventTarget, type: string, pointerType: string, y: number, extra: PointerEventInit = {}) =>
	target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType, isPrimary: true, pointerId: 2, button: 0, clientX: 0, clientY: y, ...extra }));

test('a held text lifts at once and selects nothing, where a hold selects an item', () => {
	const { host, text } = setUp();
	touch(text, 'pointerdown', 0);
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.selectHold).not.toHaveBeenCalled();
	expect(text.classList.contains('princelists-lifted')).toBe(true);
});

test('a held item is selected and waits for the finger to move before it lifts', () => {
	const { host, item } = setUp();
	touch(item, 'pointerdown', 0);
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.selectHold).toHaveBeenCalledWith(0);
	expect(item.classList.contains('princelists-lifted')).toBe(false);
});

test('does not mark another row as pressed while a card is open, while still allowing a hold to select', () => {
	const { host, item, heading } = setUp();
	(host as unknown as { hasOpenCard: boolean }).hasOpenCard = true;

	touch(item, 'pointerdown', 0);
	expect(item.classList.contains('princelists-pressed')).toBe(false);
	touch(item, 'pointerup', 0);

	pointer(heading, 'pointerdown', 'pen', 0);
	expect(heading.classList.contains('princelists-pressed')).toBe(false);
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.selectHold).toHaveBeenCalledWith(1);
});

test('a text dragged and released drops as a text, from its first line', () => {
	const { host, text } = setUp();
	touch(text, 'pointerdown', 0);
	vi.advanceTimersByTime(HOLD_MS);
	touch(text, 'pointermove', 40);
	touch(text, 'pointerup', 40);
	expect(aimCarried).toHaveBeenLastCalledWith([], { line: 2, kind: 'text' }, null, expect.anything());
	expect(host.drop).toHaveBeenCalledWith(2, DROP);
});

test('a pen hold selects a row, tracks moves outside rowsEl via window, and drops on release', () => {
	const { host, rowsEl, heading } = setUp();
	const capturedIds = new Set<number>();
	const setPointerCapture = vi.fn((id: number) => capturedIds.add(id));
	const releasePointerCapture = vi.fn((id: number) => capturedIds.delete(id));
	rowsEl.setPointerCapture = setPointerCapture;
	rowsEl.hasPointerCapture = vi.fn((id: number) => capturedIds.has(id));
	rowsEl.releasePointerCapture = releasePointerCapture;

	pointer(heading, 'pointerdown', 'pen', 0);
	expect(heading.classList.contains('princelists-pressed')).toBe(true);
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.selectHold).toHaveBeenCalledWith(1);
	expect(setPointerCapture).toHaveBeenCalledWith(2);

	pointer(window, 'pointermove', 'pen', 40);
	expect(heading.classList.contains('princelists-lifted')).toBe(true);
	pointer(window, 'pointerup', 'pen', 40);

	expect(releasePointerCapture).toHaveBeenCalledWith(2);
	expect(host.drop).toHaveBeenCalledWith(1, DROP);
});

test('a pen swipe past tolerance before the hold cancels the hold so it can scroll', () => {
	const { host, item } = setUp();
	pointer(item, 'pointerdown', 'pen', 0);
	pointer(window, 'pointermove', 'pen', 20);
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.selectHold).not.toHaveBeenCalled();
	expect(item.classList.contains('princelists-pressed')).toBe(false);
	expect(item.classList.contains('princelists-lifted')).toBe(false);
});

test('ignores secondary pen buttons, modified pen presses, and mouse presses', () => {
	const { host, item } = setUp();
	pointer(item, 'pointerdown', 'pen', 0, { button: 2 });
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.selectHold).not.toHaveBeenCalled();

	pointer(item, 'pointerdown', 'pen', 0, { shiftKey: true });
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.selectHold).not.toHaveBeenCalled();

	pointer(item, 'pointerdown', 'mouse', 0);
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.selectHold).not.toHaveBeenCalled();
});

test('window blur and rowsEl lostpointercapture cancel a lifted pen drag and reset swallowNextClick', () => {
	const { host, rowsEl, text } = setUp();
	const capturedIds = new Set<number>();
	rowsEl.setPointerCapture = vi.fn((id: number) => capturedIds.add(id));
	rowsEl.hasPointerCapture = vi.fn((id: number) => capturedIds.has(id));
	rowsEl.releasePointerCapture = vi.fn((id: number) => capturedIds.delete(id));

	pointer(text, 'pointerdown', 'pen', 0);
	vi.advanceTimersByTime(HOLD_MS);
	expect(text.classList.contains('princelists-lifted')).toBe(true);
	expect(host.swallowNextClick).toBe(true);
	window.dispatchEvent(new Event('blur'));
	expect(text.classList.contains('princelists-lifted')).toBe(false);
	vi.advanceTimersByTime(10);
	expect(host.swallowNextClick).toBe(false);

	pointer(text, 'pointerdown', 'pen', 0);
	vi.advanceTimersByTime(HOLD_MS);
	expect(text.classList.contains('princelists-lifted')).toBe(true);
	expect(host.swallowNextClick).toBe(true);
	// A bubbled lostpointercapture from a child does not abort rowsEl's capture.
	text.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 2 }));
	expect(text.classList.contains('princelists-lifted')).toBe(true);
	rowsEl.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 2 }));
	expect(text.classList.contains('princelists-lifted')).toBe(false);
	vi.advanceTimersByTime(10);
	expect(host.swallowNextClick).toBe(false);
	expect(host.drop).not.toHaveBeenCalled();
});

test('pointerup keeps swallowNextClick armed until the mobile click fallback elapses or a new pointerdown arrives', () => {
	const { host, text } = setUp();
	pointer(text, 'pointerdown', 'pen', 0);
	vi.advanceTimersByTime(HOLD_MS);
	pointer(window, 'pointerup', 'pen', 0);
	vi.advanceTimersByTime(100);
	expect(host.swallowNextClick).toBe(true);
	vi.advanceTimersByTime(450);
	expect(host.swallowNextClick).toBe(false);

	// A new pointerdown during the 500 ms fallback clears swallowNextClick immediately and cancels the timer.
	pointer(text, 'pointerdown', 'pen', 0);
	vi.advanceTimersByTime(HOLD_MS);
	pointer(window, 'pointerup', 'pen', 0);
	vi.advanceTimersByTime(100);
	expect(host.swallowNextClick).toBe(true);
	pointer(text, 'pointerdown', 'mouse', 0);
	expect(host.swallowNextClick).toBe(false);
	host.swallowNextClick = true;
	vi.advanceTimersByTime(500);
	expect(host.swallowNextClick).toBe(true);
});

test('while sorted, holding an item resets swallowNextClick after pointerup fallback or pointercancel', () => {
	const { host, item } = setUp();
	(host as unknown as { sorted: boolean }).sorted = true;
	touch(item, 'pointerdown', 0);
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.swallowNextClick).toBe(true);
	touch(item, 'pointerup', 40);
	vi.advanceTimersByTime(100);
	expect(host.swallowNextClick).toBe(true);
	vi.advanceTimersByTime(450);
	expect(host.swallowNextClick).toBe(false);

	touch(item, 'pointerdown', 0);
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.swallowNextClick).toBe(true);
	touch(item, 'pointercancel', 0);
	vi.advanceTimersByTime(10);
	expect(host.swallowNextClick).toBe(false);
});

test('a new primary pointerdown anywhere abandons an orphaned swallowed press and clears swallowNextClick', () => {
	const { host, item, text } = setUp();

	// Abandoned by a new primary pen tap on a row.
	pointer(item, 'pointerdown', 'pen', 0, { pointerId: 2 });
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.swallowNextClick).toBe(true);
	pointer(item, 'pointerdown', 'pen', 0, { pointerId: 3 });
	expect(host.swallowNextClick).toBe(false);
	pointer(window, 'pointerup', 'pen', 0, { pointerId: 3 });
	expect(host.swallowNextClick).toBe(false);

	// Abandoned by a mouse pointerdown on a row.
	pointer(text, 'pointerdown', 'pen', 0, { pointerId: 4 });
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.swallowNextClick).toBe(true);
	expect(text.classList.contains('princelists-lifted')).toBe(true);
	pointer(text, 'pointerdown', 'mouse', 0, { pointerId: 5 });
	expect(host.swallowNextClick).toBe(false);
	expect(text.classList.contains('princelists-lifted')).toBe(false);

	// Abandoned by a primary tap outside rowsEl (e.g. selection bar or toolbar), while a non-primary second touch leaves it active.
	const outside = document.body.appendChild(document.createElement('button'));
	pointer(text, 'pointerdown', 'pen', 0, { pointerId: 6 });
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.swallowNextClick).toBe(true);
	expect(text.classList.contains('princelists-lifted')).toBe(true);
	pointer(outside, 'pointerdown', 'touch', 0, { pointerId: 7, isPrimary: false });
	expect(host.swallowNextClick).toBe(true);
	expect(text.classList.contains('princelists-lifted')).toBe(true);
	pointer(outside, 'pointerdown', 'touch', 0, { pointerId: 8, isPrimary: true });
	expect(host.swallowNextClick).toBe(false);
	expect(text.classList.contains('princelists-lifted')).toBe(false);
});

test('while sorted, holding an item selects it without lifting or dropping on move', () => {
	const { host, item } = setUp();
	(host as unknown as { sorted: boolean }).sorted = true;
	touch(item, 'pointerdown', 0);
	vi.advanceTimersByTime(HOLD_MS);
	expect(host.selectHold).toHaveBeenCalledWith(0);
	expect(host.swallowNextClick).toBe(true);
	touch(item, 'pointermove', 40);
	touch(item, 'pointerup', 40);
	expect(item.classList.contains('princelists-lifted')).toBe(false);
	expect(host.drop).not.toHaveBeenCalled();
});

test('while sorted, holding a text block does not lift, select, or drop', () => {
	const { host, text } = setUp();
	(host as unknown as { sorted: boolean }).sorted = true;
	touch(text, 'pointerdown', 0);
	vi.advanceTimersByTime(HOLD_MS);
	touch(text, 'pointermove', 40);
	touch(text, 'pointerup', 40);
	expect(host.selectHold).not.toHaveBeenCalled();
	expect(text.classList.contains('princelists-lifted')).toBe(false);
	expect(host.drop).not.toHaveBeenCalled();
});
