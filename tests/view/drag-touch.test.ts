// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HOLD_MS } from '../../src/core/touch-drag';
import type { RowDragHost } from '../../src/view/drag-host';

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

beforeEach(() => {
	vi.useFakeTimers();
	aimCarried.mockReset().mockReturnValue(DROP);
});
afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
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
		component: { registerDomEvent: (el: HTMLElement, type: string, listener: EventListener) => el.addEventListener(type, listener), register: () => {} },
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
	return { host, item: row('princelists-item', 0), text: row('princelists-text', 2) };
}

const touch = (el: HTMLElement, type: string, y: number) =>
	el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 0, clientY: y }));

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

test('a text dragged and released drops as a text, from its first line', () => {
	const { host, text } = setUp();
	touch(text, 'pointerdown', 0);
	vi.advanceTimersByTime(HOLD_MS);
	touch(text, 'pointermove', 40);
	touch(text, 'pointerup', 40);
	expect(aimCarried).toHaveBeenLastCalledWith([], { line: 2, kind: 'text' }, null, expect.anything());
	expect(host.drop).toHaveBeenCalledWith(2, DROP);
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
