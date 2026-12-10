// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, expect, test, vi } from 'vitest';
import type { RowDragHost } from '../../src/view/drag-host';

const { aimCarried, platform } = vi.hoisted(() => ({
	aimCarried: vi.fn<(...args: unknown[]) => unknown>(),
	platform: { isMobile: false },
}));

vi.mock('obsidian', () => ({ Platform: platform }));

vi.mock('../../src/view/render-list', () => ({
	DRAGGING_CLASS: 'princelists-dragging',
	forgetDrawn: () => {},
	HEADING_CLASS: 'princelists-heading',
	ITEM_CLASS: 'princelists-item',
	LINE_ATTR: 'data-princelists-line',
	lineOf: (el: Element) => (el.hasAttribute('data-princelists-line') ? Number(el.getAttribute('data-princelists-line')) : null),
	TEXT_CLASS: 'princelists-text',
	TICK_SELECTOR: '.princelists-checkbox, .princelists-tick-zone',
}));
vi.mock('../../src/view/card', () => ({ CARD_CLASS: 'princelists-card' }));
vi.mock('../../src/view/collapse', () => ({ COLLAPSE_CLASS: 'princelists-collapse' }));
vi.mock('../../src/view/drag-host', () => ({
	carry: (host: RowDragHost, line: number) => {
		const carried = host.dragged(line);
		return carried ? carried.filter((other) => other !== line).map((other) => host.track(other)) : null;
	},
	COUNT_ATTR: 'data-count',
	liftInPlace: (_scroll: unknown, _row: unknown, before: () => void) => before(),
}));
vi.mock('../../src/view/move', () => ({
	aimCarried,
	markDrop: () => null,
	shownRows: () => [
		{ line: 0, kind: 'item' },
		{ line: 1, kind: 'item' },
		{ line: 2, kind: 'text' },
	],
}));

const { enableMouseDrag } = await import('../../src/view/drag-mouse');

const cleanups: Array<() => void> = [];

afterEach(() => {
	for (const cb of cleanups.splice(0)) cb();
	aimCarried.mockReset();
	platform.isMobile = false;
	document.body.replaceChildren();
});

function makePointer(type: string, pointerType: string, clientX: number, clientY: number): Event {
	const evt = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY });
	Object.defineProperty(evt, 'pointerType', { value: pointerType });
	Object.defineProperty(evt, 'isPrimary', { value: true });
	Object.defineProperty(evt, 'pointerId', { value: 1 });
	return evt;
}

function makeMousePointer(type: string, clientX: number, clientY: number): Event {
	return makePointer(type, 'mouse', clientX, clientY);
}

function rect(top: number, height = 40): DOMRect {
	return { top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON: () => ({}) };
}

function setUp() {
	const rowsEl = document.body.appendChild(document.createElement('div'));
	rowsEl.getBoundingClientRect = () => rect(0, 120);
	const row = (cls: string, line: number, top: number) => {
		const el = rowsEl.appendChild(document.createElement('div'));
		el.classList.add(cls);
		el.setAttribute('data-princelists-line', String(line));
		el.getBoundingClientRect = () => rect(top, 40);
		return el;
	};
	const item0 = row('princelists-item', 0, 0);
	const itemLink = item0.appendChild(document.createElement('a'));
	const item1 = row('princelists-item', 1, 40);
	const textRow = row('princelists-text', 2, 80);
	const textLink = textRow.appendChild(document.createElement('a'));

	const host = {
		component: {
			registerDomEvent: (el: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions) => {
				el.addEventListener(type, listener, options);
				cleanups.push(() => el.removeEventListener(type, listener, options));
			},
			register: (cb: () => void) => cleanups.push(cb),
		},
		rowsEl,
		edgeScroll: null,
		liftScrollEl: null,
		dragsHeadings: true,
		swallowNextClick: false,
		selectsOnHold: true,
		beforeLift: vi.fn(),
		dragged: vi.fn<() => readonly number[] | null>(() => null),
		endSelection: vi.fn(),
		drop: vi.fn(),
		track: (line: number) => ({ line }),
		untrack: vi.fn(),
	};
	enableMouseDrag(host as unknown as RowDragHost);
	return { host, rowsEl, item0, item1, itemLink, textRow, textLink };
}

test('a press on a link in a text lets the text drag, not the link', () => {
	const { textLink } = setUp();
	textLink.dispatchEvent(makeMousePointer('pointerdown', 10, 90));
	expect(textLink.getAttribute('draggable')).toBe('false');
});

test('a touch or mobile pen press on a link or picture in a text also marks it undraggable without starting a mouse drag', () => {
	platform.isMobile = true;
	const { textRow, textLink } = setUp();
	const textImg = textRow.appendChild(document.createElement('img'));

	textLink.dispatchEvent(makePointer('pointerdown', 'touch', 10, 90));
	window.dispatchEvent(makePointer('pointermove', 'touch', 10, 150));
	expect(textLink.getAttribute('draggable')).toBe('false');
	expect(textRow.classList.contains('princelists-lifted')).toBe(false);

	textImg.dispatchEvent(makePointer('pointerdown', 'pen', 10, 90));
	window.dispatchEvent(makePointer('pointermove', 'pen', 10, 150));
	expect(textImg.getAttribute('draggable')).toBe('false');
	expect(textRow.classList.contains('princelists-lifted')).toBe(false);
});

test('a link in an item\'s title still drags as itself', () => {
	const { itemLink, item0 } = setUp();
	itemLink.dispatchEvent(makeMousePointer('pointerdown', 10, 10));
	window.dispatchEvent(makeMousePointer('pointermove', 10, 70));
	expect(itemLink.getAttribute('draggable')).toBeNull();
	expect(item0.classList.contains('princelists-lifted')).toBe(false);
});

test('dragging a row lifts it under the pointer, shuffles intervening rows live, and drops on release', () => {
	const drop = { item: { place: { after: 1 }, line: 1, above: false } };
	aimCarried.mockReturnValue(drop);
	const { host, rowsEl, item0, item1 } = setUp();

	item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
	window.dispatchEvent(makeMousePointer('pointermove', 35, 70));

	expect(rowsEl.classList.contains('princelists-dragging')).toBe(true);
	expect(item0.classList.contains('princelists-lifted')).toBe(true);
	expect(item0.style.getPropertyValue('--princelists-lift-x')).toBe('15px');
	expect(item0.style.getPropertyValue('--princelists-lift')).toBe('60px');
	expect(item1.classList.contains('princelists-shifted')).toBe(true);
	expect(item1.style.getPropertyValue('--princelists-shift-y')).toBe('-40px');

	window.dispatchEvent(makeMousePointer('pointerup', 35, 70));

	expect(host.drop).toHaveBeenCalledWith(0, drop);
	expect(rowsEl.classList.contains('princelists-dragging')).toBe(false);
	expect(item0.classList.contains('princelists-lifted')).toBe(false);
	expect(item1.classList.contains('princelists-shifted')).toBe(false);
});

test('pressing Escape cancels an active drag without dropping and restores shifted rows', () => {
	const drop = { item: { place: { after: 1 }, line: 1, above: false } };
	aimCarried.mockReturnValue(drop);
	const { host, rowsEl, item0, item1 } = setUp();

	item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
	window.dispatchEvent(makeMousePointer('pointermove', 20, 70));
	expect(item0.classList.contains('princelists-lifted')).toBe(true);

	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
	window.dispatchEvent(makeMousePointer('pointerup', 20, 70));

	expect(host.drop).not.toHaveBeenCalled();
	expect(rowsEl.classList.contains('princelists-dragging')).toBe(false);
	expect(item0.classList.contains('princelists-lifted')).toBe(false);
	expect(item1.style.getPropertyValue('--princelists-shift-y')).toBe('');
});

test('window resize cancels an active drag without dropping', () => {
	const drop = { item: { place: { after: 1 }, line: 1, above: false } };
	aimCarried.mockReturnValue(drop);
	const { host, rowsEl, item0 } = setUp();

	item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
	window.dispatchEvent(makeMousePointer('pointermove', 20, 70));
	expect(item0.classList.contains('princelists-lifted')).toBe(true);

	window.dispatchEvent(new Event('resize'));
	window.dispatchEvent(makeMousePointer('pointerup', 20, 70));

	expect(host.drop).not.toHaveBeenCalled();
	expect(rowsEl.classList.contains('princelists-dragging')).toBe(false);
});

test('pressing on a gallery tile image starts a drag and shows the grey drop slot', () => {
	const drop = { item: { place: { after: 1 }, line: 1, above: false } };
	aimCarried.mockReturnValue(drop);
	const { rowsEl, item0, item1 } = setUp();
	item0.classList.add('princelists-gallery-tile');
	item1.classList.add('princelists-gallery-tile');
	item0.getBoundingClientRect = () => ({ top: 0, bottom: 100, left: 0, right: 100, width: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) });
	item1.getBoundingClientRect = () => ({ top: 0, bottom: 100, left: 110, right: 210, width: 100, height: 100, x: 110, y: 0, toJSON: () => ({}) });
	const img = document.createElement('img');
	img.className = 'princelists-gallery-img';
	item0.appendChild(img);

	img.dispatchEvent(makeMousePointer('pointerdown', 50, 50));
	window.dispatchEvent(makeMousePointer('pointermove', 160, 50));

	expect(item0.classList.contains('princelists-lifted')).toBe(true);
	const slot = rowsEl.querySelector<HTMLElement>('.princelists-drop-slot');
	expect(slot?.classList.contains('is-visible')).toBe(true);
	expect(slot?.classList.contains('is-tile')).toBe(true);

	window.dispatchEvent(makeMousePointer('pointerup', 160, 50));
	expect(rowsEl.querySelector('.princelists-drop-slot')).toBeNull();
});

test('multi-select drag excludes carried rows from hit-testing so aimCarried never receives a moving line', () => {
	aimCarried.mockReset();
	const drop = { group: { place: { afterText: 2 }, line: 2, above: false }, rows: [0, 1] };
	aimCarried.mockReturnValue(drop);
	const { host, item0 } = setUp();
	host.dragged.mockReturnValue([0, 1]);

	item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
	// Move into original item1's y range (40..80): compacted hit-testing targets textRow (line 2), never moving line 1.
	window.dispatchEvent(makeMousePointer('pointermove', 20, 60));

	const calls = aimCarried.mock.calls;
	const lastCall = calls[calls.length - 1];
	expect(lastCall?.[3]).toEqual({ line: 2, below: false });
	window.dispatchEvent(makeMousePointer('pointerup', 20, 60));
	expect(host.drop).toHaveBeenCalledWith(0, drop);
});

test('hovering over the dragged row\'s own slot shows the grey box; dragging past the horizontal margin hides it', () => {
	aimCarried.mockReturnValue(null);
	const { rowsEl, item0 } = setUp();

	item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
	window.dispatchEvent(makeMousePointer('pointermove', 30, 10));

	const slot = rowsEl.querySelector<HTMLElement>('.princelists-drop-slot');
	expect(slot?.classList.contains('is-visible')).toBe(true);
	expect(slot?.style.getPropertyValue('--princelists-slot-y')).toBe('0px');

	// Dragging past OFF_LIST_MARGIN_PX (48px) cancels and hides the slot.
	window.dispatchEvent(makeMousePointer('pointermove', 400, 10));
	expect(slot?.classList.contains('is-visible')).toBe(false);

	window.dispatchEvent(makeMousePointer('pointerup', 400, 10));
});

test('releasing a valid drop glides the lifted row into its landing slot before committing the drop', () => {
	vi.useFakeTimers();
	const hadMatchMedia = 'matchMedia' in window;
	const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
	Object.defineProperty(window, 'matchMedia', {
		configurable: true,
		writable: true,
		value: vi.fn(() => ({ matches: false }) as MediaQueryList),
	});
	try {
		const drop = { item: { place: { after: 1 }, line: 1, above: false } };
		aimCarried.mockReturnValue(drop);
		const { host, rowsEl, item0, item1 } = setUp();

		item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
		window.dispatchEvent(makeMousePointer('pointermove', 35, 70));
		window.dispatchEvent(makeMousePointer('pointerup', 35, 70));

		// During the 150ms settle glide, item0 eases to its landing offset (0, 40) and item1 stays shifted.
		expect(item0.classList.contains('princelists-settling')).toBe(true);
		expect(item0.style.getPropertyValue('--princelists-lift-x')).toBe('0px');
		expect(item0.style.getPropertyValue('--princelists-lift')).toBe('40px');
		expect(item1.style.getPropertyValue('--princelists-shift-y')).toBe('-40px');
		expect(host.drop).not.toHaveBeenCalled();

		vi.advanceTimersByTime(220);
		expect(host.drop).toHaveBeenCalledWith(0, drop);

		vi.advanceTimersByTime(250);
		expect(item0.classList.contains('princelists-settling')).toBe(false);
		expect(item0.classList.contains('princelists-lifted')).toBe(false);
		expect(rowsEl.classList.contains('princelists-dragging')).toBe(false);
	} finally {
		if (descriptor) Object.defineProperty(window, 'matchMedia', descriptor);
		else if (!hadMatchMedia) Reflect.deleteProperty(window, 'matchMedia');
		vi.useRealTimers();
	}
});

test('aborts the delayed drop if the dragged row detaches during the settle glide', () => {
	vi.useFakeTimers();
	const hadMatchMedia = 'matchMedia' in window;
	const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
	Object.defineProperty(window, 'matchMedia', {
		configurable: true,
		writable: true,
		value: vi.fn(() => ({ matches: false }) as MediaQueryList),
	});
	try {
		const drop = { item: { place: { after: 1 }, line: 1, above: false } };
		aimCarried.mockReturnValue(drop);
		const { host, item0 } = setUp();

		item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
		window.dispatchEvent(makeMousePointer('pointermove', 35, 70));
		window.dispatchEvent(makeMousePointer('pointerup', 35, 70));

		// Simulate an external redraw detaching item0 before the 150ms glide ends.
		item0.remove();
		vi.advanceTimersByTime(220);

		expect(host.drop).not.toHaveBeenCalled();
	} finally {
		if (descriptor) Object.defineProperty(window, 'matchMedia', descriptor);
		else if (!hadMatchMedia) Reflect.deleteProperty(window, 'matchMedia');
		vi.useRealTimers();
	}
});

test('resets swallowNextClick when an armed desktop drag is canceled by Escape or blur', () => {
	vi.useFakeTimers();
	try {
		const { host, item0 } = setUp();

		// Cancel via Escape + pointerup.
		item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
		window.dispatchEvent(makeMousePointer('pointermove', 35, 70));
		expect(host.swallowNextClick).toBe(true);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		window.dispatchEvent(makeMousePointer('pointerup', 35, 70));
		vi.advanceTimersByTime(10);
		expect(host.swallowNextClick).toBe(false);

		// Cancel via window blur.
		item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
		window.dispatchEvent(makeMousePointer('pointermove', 35, 70));
		expect(host.swallowNextClick).toBe(true);
		window.dispatchEvent(new Event('blur'));
		vi.advanceTimersByTime(10);
		expect(host.swallowNextClick).toBe(false);

		// Cancel via Escape followed by window blur (no pointerup).
		item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
		window.dispatchEvent(makeMousePointer('pointermove', 35, 70));
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		window.dispatchEvent(new Event('blur'));
		vi.advanceTimersByTime(10);
		expect(host.swallowNextClick).toBe(false);

		// Cancel via mid-drag row detach followed by pointerup.
		item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
		window.dispatchEvent(makeMousePointer('pointermove', 35, 70));
		item0.remove();
		window.dispatchEvent(makeMousePointer('pointermove', 40, 80));
		window.dispatchEvent(makeMousePointer('pointerup', 40, 80));
		vi.advanceTimersByTime(10);
		expect(host.swallowNextClick).toBe(false);
	} finally {
		vi.useRealTimers();
	}
});

test('on mobile, mouse drags immediately while pen is left to touch drag', () => {
	platform.isMobile = true;
	const drop = { item: { place: { after: 1 }, line: 1, above: false } };
	aimCarried.mockReturnValue(drop);
	const { host, item0 } = setUp();

	item0.dispatchEvent(makePointer('pointerdown', 'pen', 20, 10));
	window.dispatchEvent(makePointer('pointermove', 'pen', 20, 70));
	expect(item0.classList.contains('princelists-lifted')).toBe(false);

	item0.dispatchEvent(makePointer('pointerdown', 'mouse', 20, 10));
	window.dispatchEvent(makePointer('pointermove', 'mouse', 20, 70));
	expect(item0.classList.contains('princelists-lifted')).toBe(true);
	window.dispatchEvent(makePointer('pointerup', 'mouse', 20, 70));
	expect(host.drop).toHaveBeenCalledWith(0, drop);
});

test('on desktop, pen drags immediately like a mouse', () => {
	platform.isMobile = false;
	const drop = { item: { place: { after: 1 }, line: 1, above: false } };
	aimCarried.mockReturnValue(drop);
	const { host, item0 } = setUp();

	item0.dispatchEvent(makePointer('pointerdown', 'pen', 20, 10));
	window.dispatchEvent(makePointer('pointermove', 'pen', 20, 70));
	expect(item0.classList.contains('princelists-lifted')).toBe(true);
	window.dispatchEvent(makePointer('pointerup', 'pen', 20, 70));
	expect(host.drop).toHaveBeenCalledWith(0, drop);
});

test('while sorted, dragging a row does not lift or drop', () => {
	const { host, item0 } = setUp();
	(host as unknown as { sorted: boolean }).sorted = true;
	item0.dispatchEvent(makeMousePointer('pointerdown', 20, 10));
	window.dispatchEvent(makeMousePointer('pointermove', 20, 70));
	window.dispatchEvent(makeMousePointer('pointerup', 20, 70));
	expect(item0.classList.contains('princelists-lifted')).toBe(false);
	expect(host.drop).not.toHaveBeenCalled();
});
