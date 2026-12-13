// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { HOLD_MS, MOVE_TOLERANCE_PX } from '../../src/core/touch-drag';
import { PRESSED_CLASS } from '../../src/view/row-classes';
import type { SelectionHost } from '../../src/view/selection-host';

const platform = vi.hoisted(() => ({ isDesktop: true, isMobile: false, isPhone: false }));

vi.mock('obsidian', () => ({
	Platform: platform,
	setIcon: () => {},
	setTooltip: () => {},
}));

const closeCardForSelectionSpy = vi.fn<() => number | null>(() => null);
const drawSelectionSpy = vi.fn<() => void>();
const focusListSpy = vi.fn<() => void>();
const selectOnHoldSpy = vi.fn<() => void>();

vi.mock('../../src/view/select', () => ({
	closeCardForSelection: () => closeCardForSelectionSpy(),
	drawSelection: () => {
		drawSelectionSpy();
	},
	focusList: () => {
		focusListSpy();
	},
	selectOnHold: () => {
		selectOnHoldSpy();
	},
}));

vi.mock('../../src/view/card', () => ({
	CARD_CLASS: 'princelists-card',
	isNewEmptyItem: () => false,
}));

const { DRAGGING_CLASS, HEADING_CLASS, ITEM_CLASS, LINE_ATTR } = await import('../../src/view/render-list');
const { enableMouseHold } = await import('../../src/view/hold-mouse');

type GlobalWin = Window & typeof globalThis;

const migrationCallbacks = new WeakMap<HTMLElement, Set<(win: Window) => void>>();

let cleanups: Array<() => void> = [];
let restoreMigrate: (() => void) | null = null;

beforeEach(() => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	document.body.replaceChildren();
	cleanups = [];
	const spy = vi.spyOn(HTMLElement.prototype, 'onWindowMigrated').mockImplementation(function (
		this: HTMLElement,
		callback: (win: Window) => void,
	) {
		let set = migrationCallbacks.get(this);
		if (!set) {
			set = new Set();
			migrationCallbacks.set(this, set);
		}
		set.add(callback);
		return () => {
			set?.delete(callback);
		};
	});
	restoreMigrate = () => spy.mockRestore();
});

afterEach(() => {
	for (const cb of cleanups.splice(0)) cb();
	restoreMigrate?.();
	restoreMigrate = null;
	platform.isDesktop = true;
	platform.isMobile = false;
	vi.useRealTimers();
});

function makeSecondWindow(): { secondWin: GlobalWin; secondDoc: Document } {
	const iframe = document.body.appendChild(document.createElement('iframe'));
	const secondWin = iframe.contentWindow as GlobalWin;
	const secondDoc = iframe.contentDocument!;
	Object.defineProperty(secondWin.Event.prototype, 'targetNode', {
		configurable: true,
		get(this: Event) {
			return this.target instanceof secondWin.Node || this.target instanceof Node ? this.target : null;
		},
	});
	return { secondWin, secondDoc };
}

function makePointer(
	win: GlobalWin,
	type: string,
	init: MouseEventInit & { pointerType?: string } = {},
): Event {
	const { pointerType = 'mouse', ...mouseInit } = init;
	const evt = new win.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: 10, ...mouseInit });
	Object.defineProperty(evt, 'pointerType', { value: pointerType });
	Object.defineProperty(evt, 'isPrimary', { value: true });
	return evt;
}

function makePointerDown(win: GlobalWin, pointerType = 'mouse'): Event {
	return makePointer(win, 'pointerdown', { pointerType });
}

function makeMouseDown(win: GlobalWin): Event {
	return makePointerDown(win, 'mouse');
}

function makeHost(): { host: SelectionHost; rowsEl: HTMLElement; headingRow: HTMLElement; itemRow: HTMLElement } {
	const rowsEl = document.body.appendChild(document.createElement('div'));
	const headingRow = rowsEl.appendChild(document.createElement('div'));
	headingRow.className = HEADING_CLASS;
	headingRow.setAttribute(LINE_ATTR, '2');
	const itemRow = rowsEl.appendChild(document.createElement('div'));
	itemRow.className = ITEM_CLASS;
	itemRow.setAttribute(LINE_ATTR, '3');

	const host = {
		selecting: false,
		selectionRowsEl: rowsEl,
		selectionFocusEl: rowsEl,
		card: null,
		selected: 3,
		swallowNextClick: false,
		register(cb: () => void) {
			cleanups.push(cb);
		},
		registerDomEvent(el: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions) {
			el.addEventListener(type, listener, options);
			cleanups.push(() => el.removeEventListener(type, listener, options));
		},
	} as unknown as SelectionHost;

	enableMouseHold(host);
	return { host, rowsEl, headingRow, itemRow };
}

function migrate(rowsEl: HTMLElement, targetDoc: Document, targetWin: Window): void {
	targetDoc.body.appendChild(rowsEl);
	for (const cb of migrationCallbacks.get(rowsEl) ?? []) cb(targetWin);
}

describe('enableMouseHold window migration (#655)', () => {
	test('pointerup in the new window forgets a short press so nothing is selected after HOLD_MS', () => {
		const { rowsEl, headingRow } = makeHost();
		const { secondWin, secondDoc } = makeSecondWindow();
		migrate(rowsEl, secondDoc, secondWin);

		headingRow.dispatchEvent(makeMouseDown(secondWin));
		secondWin.dispatchEvent(new secondWin.MouseEvent('pointerup'));
		vi.advanceTimersByTime(HOLD_MS + 50);

		expect(selectOnHoldSpy).not.toHaveBeenCalled();
	});

	test('pointerup in the new window closes a held card, and pointerup in the old window is ignored', () => {
		const { host, rowsEl, itemRow } = makeHost();
		const cardEl = document.createElement('div');
		host.card = { el: cardEl } as unknown as SelectionHost['card'];
		closeCardForSelectionSpy.mockReturnValueOnce(3);

		const { secondWin, secondDoc } = makeSecondWindow();
		migrate(rowsEl, secondDoc, secondWin);

		itemRow.dispatchEvent(makeMouseDown(secondWin));
		// Old window pointerup while rowsEl is in secondWin must NOT cancel the hold.
		window.dispatchEvent(new MouseEvent('pointerup'));
		vi.advanceTimersByTime(HOLD_MS + 50);

		expect(selectOnHoldSpy).toHaveBeenCalledTimes(1);
		expect(closeCardForSelectionSpy).not.toHaveBeenCalled();

		// Old window pointerup must NOT close the held card either.
		window.dispatchEvent(new MouseEvent('pointerup'));
		expect(closeCardForSelectionSpy).not.toHaveBeenCalled();

		// New window pointerup closes the held card.
		secondWin.dispatchEvent(new secondWin.MouseEvent('pointerup'));
		expect(closeCardForSelectionSpy).toHaveBeenCalledTimes(1);
		expect(focusListSpy).toHaveBeenCalledTimes(1);
		expect(drawSelectionSpy).toHaveBeenCalledTimes(1);
	});

	test('blur in the new window ends a press and migrating back restores the first window', () => {
		const { rowsEl, headingRow } = makeHost();
		const { secondWin, secondDoc } = makeSecondWindow();
		migrate(rowsEl, secondDoc, secondWin);

		// Old window blur must NOT cancel a press in the new window.
		headingRow.dispatchEvent(makeMouseDown(secondWin));
		window.dispatchEvent(new Event('blur'));
		vi.advanceTimersByTime(HOLD_MS + 50);
		expect(selectOnHoldSpy).toHaveBeenCalledTimes(1);
		selectOnHoldSpy.mockClear();

		// New window blur DOES cancel a press.
		headingRow.dispatchEvent(makeMouseDown(secondWin));
		secondWin.dispatchEvent(new secondWin.Event('blur'));
		vi.advanceTimersByTime(HOLD_MS + 50);
		expect(selectOnHoldSpy).not.toHaveBeenCalled();

		// Migrate back to the first window: second window pointerup is now ignored.
		migrate(rowsEl, document, window);
		headingRow.dispatchEvent(makeMouseDown(window));
		secondWin.dispatchEvent(new secondWin.MouseEvent('pointerup'));
		vi.advanceTimersByTime(HOLD_MS + 50);
		expect(selectOnHoldSpy).toHaveBeenCalledTimes(1);
		selectOnHoldSpy.mockClear();

		// First window pointerup forgets the press again.
		headingRow.dispatchEvent(makeMouseDown(window));
		window.dispatchEvent(new MouseEvent('pointerup'));
		vi.advanceTimersByTime(HOLD_MS + 50);
		expect(selectOnHoldSpy).not.toHaveBeenCalled();
	});
});

describe('enableMouseHold pressed feedback (#524)', () => {
	test('marks an item or heading as pressed on mouse down and clears on pointerup', () => {
		const { itemRow, headingRow } = makeHost();

		itemRow.dispatchEvent(makeMouseDown(window));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(true);
		window.dispatchEvent(new MouseEvent('pointerup'));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);

		headingRow.dispatchEvent(makeMouseDown(window));
		expect(headingRow.classList.contains(PRESSED_CLASS)).toBe(true);
		window.dispatchEvent(new MouseEvent('pointerup'));
		expect(headingRow.classList.contains(PRESSED_CLASS)).toBe(false);
	});

	test('clears pressed when the hold selects the row', () => {
		const { itemRow } = makeHost();

		itemRow.dispatchEvent(makeMouseDown(window));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(true);
		vi.advanceTimersByTime(HOLD_MS);
		expect(selectOnHoldSpy).toHaveBeenCalledTimes(1);
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);
	});

	test('clears pressed when moving past tolerance or when a drag starts', () => {
		const { rowsEl, itemRow } = makeHost();

		itemRow.dispatchEvent(makeMouseDown(window));
		itemRow.dispatchEvent(makePointer(window, 'pointermove', { clientX: 10 + MOVE_TOLERANCE_PX, clientY: 10 }));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(true);

		itemRow.dispatchEvent(makePointer(window, 'pointermove', { clientX: 10 + MOVE_TOLERANCE_PX + 2, clientY: 10 }));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);

		itemRow.dispatchEvent(makeMouseDown(window));
		rowsEl.classList.add(DRAGGING_CLASS);
		itemRow.dispatchEvent(makePointer(window, 'pointermove', { clientX: 10, clientY: 10 }));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);
	});

	test('clears pressed on pointercancel, pointerleave, blur and cleanup', () => {
		const { rowsEl, itemRow } = makeHost();

		for (const cancel of [
			() => rowsEl.dispatchEvent(makePointer(window, 'pointercancel')),
			() => rowsEl.dispatchEvent(makePointer(window, 'pointerleave')),
			() => window.dispatchEvent(new Event('blur')),
		]) {
			itemRow.dispatchEvent(makeMouseDown(window));
			expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(true);
			cancel();
			expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);
		}

		itemRow.dispatchEvent(makeMouseDown(window));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(true);
		for (const cb of cleanups.splice(0)) cb();
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);
	});

	test('ignores non-mouse, secondary/modified clicks, open cards and non-hold zones', () => {
		const { itemRow } = makeHost();
		const link = itemRow.appendChild(document.createElement('a'));

		itemRow.dispatchEvent(makePointer(window, 'pointerdown', { pointerType: 'touch' }));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);

		itemRow.dispatchEvent(makePointer(window, 'pointerdown', { button: 2 }));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);

		itemRow.dispatchEvent(makePointer(window, 'pointerdown', { metaKey: true }));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);

		link.dispatchEvent(makeMouseDown(window));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);

		itemRow.classList.add('princelists-card');
		itemRow.dispatchEvent(makeMouseDown(window));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);
	});

	test('does not mark another row as pressed while a card is open, while still allowing a hold to select', () => {
		const { host, rowsEl, itemRow, headingRow } = makeHost();
		const openCardEl = rowsEl.appendChild(document.createElement('div'));
		openCardEl.className = `${ITEM_CLASS} princelists-card`;
		host.card = { el: openCardEl } as unknown as SelectionHost['card'];

		itemRow.dispatchEvent(makeMouseDown(window));
		expect(itemRow.classList.contains(PRESSED_CLASS)).toBe(false);
		window.dispatchEvent(new MouseEvent('pointerup'));

		headingRow.dispatchEvent(makeMouseDown(window));
		expect(headingRow.classList.contains(PRESSED_CLASS)).toBe(false);
		vi.advanceTimersByTime(HOLD_MS);
		expect(selectOnHoldSpy).toHaveBeenCalledTimes(1);
	});
});

describe('enableMouseHold pointer types (#126)', () => {
	test('selects on mouse hold on mobile tablets, while leaving mobile pen to touch drag', () => {
		platform.isDesktop = false;
		platform.isMobile = true;
		const { itemRow } = makeHost();

		itemRow.dispatchEvent(makePointerDown(window, 'pen'));
		vi.advanceTimersByTime(HOLD_MS + 50);
		expect(selectOnHoldSpy).not.toHaveBeenCalled();

		itemRow.dispatchEvent(makePointerDown(window, 'mouse'));
		vi.advanceTimersByTime(HOLD_MS + 50);
		expect(selectOnHoldSpy).toHaveBeenCalledTimes(1);
	});

	test('selects on pen hold on desktop', () => {
		platform.isDesktop = true;
		platform.isMobile = false;
		const { itemRow } = makeHost();

		itemRow.dispatchEvent(makePointerDown(window, 'pen'));
		vi.advanceTimersByTime(HOLD_MS + 50);
		expect(selectOnHoldSpy).toHaveBeenCalledTimes(1);
	});
});
