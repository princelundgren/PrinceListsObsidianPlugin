// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import './obsidian-dom';
import { makeDragEvents, makeMockView, pointerEvent } from './add-menu-helpers';

const state = vi.hoisted(() => ({
	isMobile: false,
	addedItems: [] as unknown[],
	addedHeadings: [] as unknown[],
	openedTexts: [] as unknown[],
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
	setIcon: (el: HTMLElement, name: string) => el.setAttribute('data-icon', name),
	setTooltip: () => undefined,
}));

vi.mock('../../src/obsidian/marker', () => ({ contentStartLine: () => 0, isListText: () => true }));
vi.mock('../../src/view/card', () => ({
	closeCard: () => undefined,
	focusCardTitle: () => undefined,
	isNewEmptyItem: () => false,
	openCard: () => undefined,
}));
vi.mock('../../src/view/heading-field', () => ({ addHeading: (_v: unknown, place: unknown) => state.addedHeadings.push(place) }));
vi.mock('../../src/view/text-editor', () => ({ TEXT_ICON: 'pilcrow', openNewText: (_v: unknown, place: unknown) => state.openedTexts.push(place) }));
vi.mock('../../src/view/collapse', () => ({ expandFor: () => undefined }));
vi.mock('../../src/view/write', () => ({
	enqueueAt: (_view: unknown, line: number | null, task: (pending: { line: number | null } | null) => Promise<void>) => {
		state.addedItems.push(line);
		void task(line === null ? null : { line });
	},
	writePlanned: () => Promise.resolve(null),
}));

const { buildNewItemButton } = await import('../../src/view/add-button');
const { ADD_HOLD_MS } = await import('../../src/view/add-menu');
const { LINE_ATTR } = await import('../../src/view/render-list');

const makeView = (md: string) => makeMockView(buildNewItemButton, md, null, () => undefined);

describe('floating + speed-dial pill drag-to-place', () => {
	let cleanup: (() => void) | null = null;

	beforeEach(() => {
		vi.useFakeTimers();
		state.isMobile = false;
		state.addedItems = [];
		state.addedHeadings = [];
		state.openedTexts = [];
	});

	afterEach(() => {
		cleanup?.();
		cleanup = null;
		vi.useRealTimers();
	});

	test('desktop drag of New heading, New text and New item drops at the aimed row; New list is not draggable', () => {
		const ctx = makeView('## Section\n- [ ] One\n- [ ] Two\n');
		cleanup = ctx.cleanup;
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => ({ left: 0, right: 200, top: 0, bottom: 40, width: 200, height: 40, x: 0, y: 0, toJSON: () => ({}) });
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const pills = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'));
		expect(pills.find((el) => el.textContent === 'New list')!.draggable).toBe(false);
		expect(pills.find((el) => el.textContent === 'New heading')!.draggable).toBe(true);
		expect(pills.find((el) => el.textContent === 'New text')!.draggable).toBe(true);

		const { dragData, dragEvent } = makeDragEvents();
		pills.find((el) => el.textContent === 'New heading')!.dispatchEvent(dragEvent('dragstart'));
		vi.runAllTimers();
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
		Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'))
			.find((el) => el.textContent === 'New text')!
			.dispatchEvent(dragEvent('dragstart'));
		vi.runAllTimers();
		row.dispatchEvent(dragEvent('dragover', 30));
		row.dispatchEvent(dragEvent('drop', 30));
		expect(state.openedTexts).toEqual([{ afterItem: 1 }]);

		dragData.clear();
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'))
			.find((el) => el.textContent === 'New item')!
			.dispatchEvent(dragEvent('dragstart'));
		vi.runAllTimers();
		row.dispatchEvent(dragEvent('dragover', 30));
		row.dispatchEvent(dragEvent('drop', 30));
		expect(state.addedItems).toEqual([1]);
	});

	test('closing the menu with Escape during an active desktop drag cancels drag state', () => {
		const ctx = makeView('## Section\n- [ ] One\n');
		cleanup = ctx.cleanup;
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => ({ left: 0, right: 200, top: 0, bottom: 40, width: 200, height: 40, x: 0, y: 0, toJSON: () => ({}) });
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const headingPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading')!;
		const { dragEvent } = makeDragEvents();

		headingPill.dispatchEvent(dragEvent('dragstart'));
		vi.runAllTimers();
		row.dispatchEvent(dragEvent('dragover', 30));
		expect(menuEl.hasClass('princelists-add-menu-mouse-dragging')).toBe(true);
		expect(row.hasClass('princelists-drop-below')).toBe(true);

		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(menuEl.hidden).toBe(true);
		expect(menuEl.hasClass('princelists-add-menu-mouse-dragging')).toBe(false);
		expect(row.hasClass('princelists-drop-below')).toBe(false);
	});

	test('desktop drag clears aim off rows and drops onto an empty list', () => {
		const ctx = makeView('## Section\n- [ ] One\n');
		cleanup = ctx.cleanup;
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => ({ left: 0, right: 200, top: 0, bottom: 40, width: 200, height: 40, x: 0, y: 0, toJSON: () => ({}) });
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const headingPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading')!;
		const { dragData, dragEvent } = makeDragEvents();

		headingPill.dispatchEvent(dragEvent('dragstart'));
		vi.runAllTimers();
		row.dispatchEvent(dragEvent('dragover', 30));
		expect(row.hasClass('princelists-drop-below')).toBe(true);

		ctx.view.listScrollEl.dispatchEvent(dragEvent('dragover', 100));
		expect(row.hasClass('princelists-drop-below')).toBe(false);
		ctx.view.listScrollEl.dispatchEvent(dragEvent('drop', 100));
		expect(state.addedHeadings).toEqual([]);

		// Dropping onto an empty list (no shown rows) inserts at top.
		row.remove();
		dragData.clear();
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'))
			.find((el) => el.textContent === 'New heading')!
			.dispatchEvent(dragEvent('dragstart'));
		vi.runAllTimers();
		ctx.view.listScrollEl.dispatchEvent(dragEvent('dragover', 10));
		ctx.view.listScrollEl.dispatchEvent(dragEvent('drop', 10));
		expect(state.addedHeadings).toEqual(['top']);
	});

	test('mobile touch drag swallows trailing click on cancel and re-aims on pointerup without double inserting', () => {
		state.isMobile = true;
		const ctx = makeView('## Section\n- [ ] One\n');
		cleanup = ctx.cleanup;
		ctx.button.setPointerCapture = () => undefined;
		ctx.view.listScrollEl.getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 200, width: 300, height: 200, x: 0, y: 0, toJSON: () => ({}) });
		const headingRow = ctx.view.listScrollEl.createDiv({ cls: 'princelists-heading', attr: { [LINE_ATTR]: '0' } });
		headingRow.getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 40, width: 300, height: 40, x: 0, y: 0, toJSON: () => ({}) });
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => ({ left: 0, right: 300, top: 40, bottom: 80, width: 300, height: 40, x: 0, y: 40, toJSON: () => ({}) });

		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 250, clientY: 180 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;
		expect(menuEl.hasClass('princelists-is-mobile')).toBe(true);
		const headingPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading')!;
		headingPill.setPointerCapture = () => undefined;

		// Canceling a touch drag keeps the menu open and swallows a trailing synthetic click.
		headingPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 220, clientY: 120 }));
		headingPill.dispatchEvent(pointerEvent('pointermove', { pointerType: 'touch', pointerId: 2, clientX: 100, clientY: 70 }));
		expect(headingPill.hasClass('princelists-new-item-lifted')).toBe(true);
		expect(menuEl.hasClass('princelists-add-menu-dragging')).toBe(true);
		expect(row.hasClass('princelists-drop-below')).toBe(true);
		headingPill.dispatchEvent(pointerEvent('pointercancel', { pointerType: 'touch', pointerId: 2 }));
		headingPill.click();
		expect(menuEl.hidden).toBe(false);
		expect(headingPill.hasClass('princelists-new-item-lifted')).toBe(false);
		expect(row.hasClass('princelists-drop-below')).toBe(false);
		expect(state.addedHeadings).toEqual([]);

		// Completing a touch drag re-aims on pointerup and ignores any trailing click.
		headingPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 3, clientX: 220, clientY: 120 }));
		headingPill.dispatchEvent(pointerEvent('pointermove', { pointerType: 'touch', pointerId: 3, clientX: 100, clientY: 70 }));
		headingPill.dispatchEvent(pointerEvent('pointerup', { pointerType: 'touch', pointerId: 3, clientX: 100, clientY: 45 }));
		headingPill.click();
		expect(menuEl.hidden).toBe(true);
		expect(state.addedHeadings).toEqual([{ underHeading: 0 }]);
	});
});
