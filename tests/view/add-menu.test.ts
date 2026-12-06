// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import './obsidian-dom';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';

const state = vi.hoisted(() => ({
	isMobile: false,
	addedItems: [] as unknown[],
	addedHeadings: [] as unknown[],
	openedTexts: [] as unknown[],
	closedCards: 0,
	newLists: 0,
	isNewEmpty: false,
}));

vi.mock('obsidian', () => ({
	Platform: {
		get isMobile() {
			return state.isMobile;
		},
		get isDesktop() {
			return !state.isMobile;
		},
	},
	setIcon: (el: HTMLElement, name: string) => {
		el.setAttribute('data-icon', name);
	},
	setTooltip: () => undefined,
}));

vi.mock('../../src/obsidian/marker', () => ({
	contentStartLine: () => 0,
	isListText: () => true,
}));

vi.mock('../../src/view/card', () => ({
	closeCard: () => {
		state.closedCards++;
	},
	focusCardTitle: () => undefined,
	isNewEmptyItem: () => state.isNewEmpty,
	openCard: () => undefined,
}));

vi.mock('../../src/view/heading-field', () => ({
	addHeading: (_view: unknown, place: unknown) => {
		state.addedHeadings.push(place);
	},
}));

vi.mock('../../src/view/text-editor', () => ({
	TEXT_ICON: 'pilcrow',
	openNewText: (_view: unknown, place: unknown) => {
		state.openedTexts.push(place);
	},
}));

vi.mock('../../src/view/collapse', () => ({
	expandFor: () => undefined,
}));

vi.mock('../../src/view/write', () => ({
	enqueueAt: (_view: unknown, line: number | null, task: (pending: { line: number | null } | null) => Promise<void>) => {
		state.addedItems.push(line);
		void task(line === null ? null : { line });
	},
	writePlanned: () => Promise.resolve(null),
}));

const { buildNewItemButton, syncNewItemButton } = await import('../../src/view/add-button');
const { ADD_HOLD_MS } = await import('../../src/view/add-menu');
const { LINE_ATTR } = await import('../../src/view/render-list');

interface MockView {
	containerEl: HTMLElement;
	contentEl: HTMLElement;
	listScrollEl: HTMLElement;
	text: string;
	selected: number | null;
	selecting: boolean;
	card: unknown;
	addsPending: number;
	swallowNextClick: boolean;
	newItemButton: HTMLButtonElement | null;
	addMenu: unknown;
	onNewList?: () => void;
	settings: () => { floatingAddButton: 'everywhere' };
	parse: () => { model: ReturnType<typeof parseList> };
	enqueue: (fn: () => Promise<void>) => Promise<void>;
	register: (cb: () => void) => void;
	registerDomEvent: (el: EventTarget, type: string, cb: EventListenerOrEventListenerObject, opts?: AddEventListenerOptions) => void;
}

function makeView(markdown: string, selected: number | null = null, withNewList = true): { view: MockView; button: HTMLButtonElement; cleanup: () => void } {
	const cleanups: (() => void)[] = [];
	const containerEl = document.body.createDiv();
	const contentEl = containerEl.createDiv();
	const listScrollEl = contentEl.createDiv();
	const view: MockView = {
		containerEl,
		contentEl,
		listScrollEl,
		text: markdown,
		selected,
		selecting: false,
		card: null,
		addsPending: 0,
		swallowNextClick: false,
		newItemButton: null,
		addMenu: null,
		onNewList: withNewList ? () => { state.newLists++; } : undefined,
		settings: () => ({ floatingAddButton: 'everywhere' }),
		parse: () => ({ model: parseList(splitLines(view.text), 0) }),
		enqueue: async (fn) => {
			await fn();
		},
		register: (cb) => cleanups.push(cb),
		registerDomEvent: (el, type, cb, opts) => {
			el.addEventListener(type, cb, opts);
			cleanups.push(() => el.removeEventListener(type, cb, opts));
		},
	};
	const button = buildNewItemButton(view as never, 'New item', null);
	view.newItemButton = button;
	return {
		view,
		button,
		cleanup: () => {
			for (const fn of cleanups) fn();
			containerEl.remove();
		},
	};
}

function pointerEvent(type: string, props: Partial<PointerEventInit> & { pointerType?: string }): Event {
	const evt = new MouseEvent(type, { bubbles: true, cancelable: true, button: props.button ?? 0, clientX: props.clientX ?? 0, clientY: props.clientY ?? 0 });
	Object.defineProperty(evt, 'pointerType', { value: props.pointerType ?? 'mouse' });
	Object.defineProperty(evt, 'pointerId', { value: props.pointerId ?? 1 });
	Object.defineProperty(evt, 'isPrimary', { value: props.isPrimary ?? true });
	return evt;
}

function itemLabels(containerEl: HTMLElement): string[] {
	return Array.from(containerEl.querySelectorAll('.princelists-add-menu-item')).map((el) => el.textContent ?? '');
}

describe('floating + speed-dial menu', () => {
	let cleanup: (() => void) | null = null;

	beforeEach(() => {
		vi.useFakeTimers();
		state.isMobile = false;
		state.addedItems = [];
		state.addedHeadings = [];
		state.openedTexts = [];
		state.closedCards = 0;
		state.newLists = 0;
		state.isNewEmpty = false;
	});

	afterEach(() => {
		cleanup?.();
		cleanup = null;
		vi.useRealTimers();
	});

	test('desktop right-click opens stacked options and clicking + again closes them', () => {
		const ctx = makeView('## Section\n- [ ] Item\n');
		cleanup = ctx.cleanup;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		expect(menuEl.hidden).toBe(true);
		expect(ctx.button.getAttribute('aria-expanded')).toBe('false');

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		expect(menuEl.hidden).toBe(false);
		expect(ctx.button.getAttribute('aria-expanded')).toBe('true');
		expect(ctx.button.hasClass('is-open')).toBe(true);
		expect(itemLabels(ctx.view.containerEl)).toEqual(['New list', 'New heading', 'New text', 'New item']);

		ctx.button.click();
		expect(menuEl.hidden).toBe(true);
		expect(ctx.button.getAttribute('aria-expanded')).toBe('false');
		expect(ctx.button.hasClass('is-open')).toBe(false);
	});

	test('omits New text in an empty list with no items or headings', () => {
		const ctx = makeView('');
		cleanup = ctx.cleanup;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		expect(itemLabels(ctx.view.containerEl)).toEqual(['New list', 'New heading', 'New item']);
	});

	test('runs New heading, New text and New list with top-of-list placement when nothing is selected', () => {
		const ctx = makeView('## First\n- [ ] A\n\n## Second\n- [ ] B\n');
		cleanup = ctx.cleanup;

		const pick = (label: string) => {
			ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
			const btn = Array.from(ctx.view.containerEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === label);
			btn?.click();
		};

		pick('New heading');
		expect(state.addedHeadings).toEqual(['first']);

		pick('New text');
		expect(state.openedTexts).toEqual([{ underHeading: 0 }]);

		pick('New list');
		expect(state.newLists).toBe(1);
	});

	test('places New heading and New text below the selected item when one is open', () => {
		const ctx = makeView('- [ ] One\n- [ ] Two\n\n## Later\n- [ ] Three\n', 0);
		cleanup = ctx.cleanup;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const headingBtn = Array.from(ctx.view.containerEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading');
		headingBtn?.click();
		expect(state.addedHeadings).toEqual([{ afterItem: 0 }]);

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const textBtn = Array.from(ctx.view.containerEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New text');
		textBtn?.click();
		expect(state.openedTexts).toEqual([{ afterItem: 0 }]);
	});

	test('desktop mouse hold opens the menu and swallows the release click; moving cancels hold', () => {
		const ctx = makeView('- [ ] One\n');
		cleanup = ctx.cleanup;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		// Moving beyond 5px cancels the hold.
		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', clientX: 10, clientY: 10 }));
		ctx.button.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', clientX: 20, clientY: 10 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		expect(menuEl.hidden).toBe(true);
		ctx.button.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', clientX: 20, clientY: 10 }));

		// Holding still opens the menu and swallows the click that follows mouseup.
		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', clientX: 10, clientY: 10 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		expect(menuEl.hidden).toBe(false);
		ctx.button.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', clientX: 10, clientY: 10 }));
		ctx.button.click();
		expect(menuEl.hidden).toBe(false);
	});

	test('mobile touch hold opens the menu while moving starts a drag instead', () => {
		state.isMobile = true;
		const ctx = makeView('- [ ] One\n');
		cleanup = ctx.cleanup;
		ctx.button.setPointerCapture = () => undefined;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		// Moving past tolerance arms drag and cancels hold.
		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 10 }));
		ctx.button.dispatchEvent(pointerEvent('pointermove', { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 30 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		expect(menuEl.hidden).toBe(true);
		expect(ctx.button.hasClass('princelists-new-item-lifted')).toBe(true);
		ctx.button.dispatchEvent(pointerEvent('pointerup', { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 30 }));

		// Holding still opens the speed dial and swallows the release click, even if lostpointercapture fires first.
		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 10, clientY: 10 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		expect(menuEl.hidden).toBe(false);
		ctx.button.dispatchEvent(pointerEvent('lostpointercapture', { pointerType: 'touch', pointerId: 2 }));
		vi.advanceTimersByTime(10);
		ctx.button.dispatchEvent(pointerEvent('pointerup', { pointerType: 'touch', pointerId: 2, clientX: 10, clientY: 10 }));
		ctx.button.click();
		expect(menuEl.hidden).toBe(false);
	});

	test('keyboard navigation moves through items even when opened by right-click without focus, and Escape restores focus to +', () => {
		const ctx = makeView('- [ ] One\n');
		cleanup = ctx.cleanup;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
		const items = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'));
		expect(document.activeElement).toBe(items[items.length - 1]);

		menuEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
		expect(document.activeElement).toBe(items[0]);

		menuEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
		expect(document.activeElement).toBe(items[1]);

		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(menuEl.hidden).toBe(true);
		expect(document.activeElement).toBe(ctx.button);
	});

	test('outside primary pointerdown closes the menu, swallows clicks and prevents mousedown in the list; right-click does not swallow', () => {
		const ctx = makeView('- [ ] One\n');
		cleanup = ctx.cleanup;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		expect(menuEl.hidden).toBe(false);

		// Right-click outside closes without setting swallowNextClick.
		ctx.view.listScrollEl.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', button: 2 }));
		expect(menuEl.hidden).toBe(true);
		expect(ctx.view.swallowNextClick).toBe(false);

		// Primary press outside closes, sets swallowNextClick, and prevents the matching mousedown.
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		ctx.view.listScrollEl.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', button: 0 }));
		expect(menuEl.hidden).toBe(true);
		expect(ctx.view.swallowNextClick).toBe(true);
		const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
		ctx.view.listScrollEl.dispatchEvent(down);
		expect(down.defaultPrevented).toBe(true);
	});

	test('desktop drag of New heading and New text drops them at the aimed row; New list is not draggable', () => {
		const ctx = makeView('## Section\n- [ ] One\n- [ ] Two\n');
		cleanup = ctx.cleanup;
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => ({ left: 0, right: 200, top: 0, bottom: 40, width: 200, height: 40, x: 0, y: 0, toJSON: () => ({}) });

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const pills = Array.from(ctx.view.containerEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'));
		const listPill = pills.find((el) => el.textContent === 'New list')!;
		const headingPill = pills.find((el) => el.textContent === 'New heading')!;
		const textPill = pills.find((el) => el.textContent === 'New text')!;
		expect(listPill.draggable).toBe(false);
		expect(headingPill.draggable).toBe(true);
		expect(textPill.draggable).toBe(true);

		const dragData = new Map<string, string>();
		const dataTransfer = {
			get types() {
				return Array.from(dragData.keys());
			},
			effectAllowed: '',
			dropEffect: '',
			setData: (k: string, v: string) => dragData.set(k, v),
		};
		const dragEvent = (type: string, clientY = 30) => {
			const evt = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
			Object.defineProperty(evt, 'dataTransfer', { value: dataTransfer });
			return evt;
		};

		headingPill.dispatchEvent(dragEvent('dragstart'));
		vi.runAllTimers();
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;
		expect(menuEl.hasClass('princelists-add-menu-mouse-dragging')).toBe(true);
		row.dispatchEvent(dragEvent('dragover', 30));
		expect(row.hasClass('princelists-drop-below')).toBe(true);
		row.dispatchEvent(dragEvent('drop', 30));
		expect(state.addedHeadings).toEqual([{ afterItem: 1 }]);
		expect(row.hasClass('princelists-drop-below')).toBe(false);
		expect(menuEl.hidden).toBe(true);
		expect(menuEl.hasClass('princelists-add-menu-mouse-dragging')).toBe(false);

		dragData.clear();
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const textPill2 = Array.from(ctx.view.containerEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New text')!;
		textPill2.dispatchEvent(dragEvent('dragstart'));
		vi.runAllTimers();
		row.dispatchEvent(dragEvent('dragover', 30));
		row.dispatchEvent(dragEvent('drop', 30));
		expect(state.openedTexts).toEqual([{ afterItem: 1 }]);

		dragData.clear();
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const itemPill = Array.from(ctx.view.containerEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New item')!;
		itemPill.dispatchEvent(dragEvent('dragstart'));
		vi.runAllTimers();
		row.dispatchEvent(dragEvent('dragover', 30));
		row.dispatchEvent(dragEvent('drop', 30));
		expect(state.addedItems).toEqual([1]);
	});

	test('mobile touch drag of a speed-dial pill lifts it, aims on the list and inserts on drop', () => {
		state.isMobile = true;
		const ctx = makeView('## Section\n- [ ] One\n');
		cleanup = ctx.cleanup;
		ctx.button.setPointerCapture = () => undefined;
		ctx.view.listScrollEl.getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 200, width: 300, height: 200, x: 0, y: 0, toJSON: () => ({}) });
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => ({ left: 0, right: 300, top: 40, bottom: 80, width: 300, height: 40, x: 0, y: 40, toJSON: () => ({}) });

		// Open menu via touch hold on +.
		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 250, clientY: 180 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;
		expect(menuEl.hasClass('princelists-is-mobile')).toBe(true);
		const headingPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading')!;
		headingPill.setPointerCapture = () => undefined;

		// Canceling a touch drag clears the lifted state without inserting.
		headingPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 220, clientY: 120 }));
		headingPill.dispatchEvent(pointerEvent('pointermove', { pointerType: 'touch', pointerId: 2, clientX: 100, clientY: 70 }));
		expect(headingPill.hasClass('princelists-new-item-lifted')).toBe(true);
		expect(menuEl.hasClass('princelists-add-menu-dragging')).toBe(true);
		expect(row.hasClass('princelists-drop-below')).toBe(true);
		headingPill.dispatchEvent(pointerEvent('pointercancel', { pointerType: 'touch', pointerId: 2 }));
		expect(headingPill.hasClass('princelists-new-item-lifted')).toBe(false);
		expect(row.hasClass('princelists-drop-below')).toBe(false);
		expect(state.addedHeadings).toEqual([]);

		// Completing a touch drag re-aims using pointerup's final coordinates and closes the menu.
		const headingRow = ctx.view.listScrollEl.createDiv({ cls: 'princelists-heading', attr: { [LINE_ATTR]: '0' } });
		headingRow.getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 40, width: 300, height: 40, x: 0, y: 0, toJSON: () => ({}) });
		ctx.view.listScrollEl.insertBefore(headingRow, row);

		headingPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 3, clientX: 220, clientY: 120 }));
		headingPill.dispatchEvent(pointerEvent('pointermove', { pointerType: 'touch', pointerId: 3, clientX: 100, clientY: 70 }));
		headingPill.dispatchEvent(pointerEvent('pointerup', { pointerType: 'touch', pointerId: 3, clientX: 100, clientY: 45 }));
		// The synthetic click that follows pointerup must not insert a second heading.
		headingPill.click();
		expect(menuEl.hidden).toBe(true);
		expect(state.addedHeadings).toEqual([{ underHeading: 0 }]);
	});

	test('closing the menu during an active desktop drag cancels drag state, and syncNewItemButton closes it when selecting', () => {
		const ctx = makeView('## Section\n- [ ] One\n');
		cleanup = ctx.cleanup;
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => ({ left: 0, right: 200, top: 0, bottom: 40, width: 200, height: 40, x: 0, y: 0, toJSON: () => ({}) });
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const headingPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading')!;
		const dragData = new Map<string, string>();
		const dataTransfer = {
			get types() {
				return Array.from(dragData.keys());
			},
			effectAllowed: '',
			dropEffect: '',
			setData: (k: string, v: string) => dragData.set(k, v),
		};
		const dragEvent = (type: string, clientY = 30) => {
			const evt = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
			Object.defineProperty(evt, 'dataTransfer', { value: dataTransfer });
			return evt;
		};

		headingPill.dispatchEvent(dragEvent('dragstart'));
		vi.runAllTimers();
		row.dispatchEvent(dragEvent('dragover', 30));
		expect(menuEl.hasClass('princelists-add-menu-mouse-dragging')).toBe(true);
		expect(row.hasClass('princelists-drop-below')).toBe(true);

		// Escape during drag cancels drag state and removes the dragging class and drop highlight.
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(menuEl.hidden).toBe(true);
		expect(menuEl.hasClass('princelists-add-menu-mouse-dragging')).toBe(false);
		expect(row.hasClass('princelists-drop-below')).toBe(false);

		// syncNewItemButton closes the menu when selecting starts.
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		expect(menuEl.hidden).toBe(false);
		ctx.view.selecting = true;
		syncNewItemButton(ctx.view as never);
		expect(menuEl.hidden).toBe(true);
	});

	test('dismisses on Tab and outside focusin, skips a brand-new empty item, and recomputes placement on click', () => {
		state.isNewEmpty = true;
		const ctx = makeView('- [ ] \n', 0);
		cleanup = ctx.cleanup;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		// Only item is a brand-new empty item: New text is omitted.
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		expect(itemLabels(ctx.view.containerEl)).toEqual(['New list', 'New heading', 'New item']);

		// Tab from the trigger button closes the menu too.
		ctx.button.focus();
		expect(menuEl.hidden).toBe(false);
		ctx.button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
		expect(menuEl.hidden).toBe(true);

		// Tab from inside the menu closes it and restores focus to + so Tab continues cleanly.
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
		menuEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
		expect(menuEl.hidden).toBe(true);
		expect(document.activeElement).toBe(ctx.button);

		// Outside focusin closes the menu.
		state.isNewEmpty = false;
		ctx.view.text = '## First\n- [ ] A\n';
		ctx.view.selected = null;
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const outside = document.body.createEl('button');
		outside.focus();
		outside.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
		expect(menuEl.hidden).toBe(true);
		outside.remove();

		// Recomputes placement at click time if text shifts while the menu is open.
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		ctx.view.text = 'Note\n\n## Shifted\n- [ ] A\n';
		const textPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New text')!;
		textPill.click();
		expect(state.openedTexts).toEqual([{ underHeading: 2 }]);
	});
});
