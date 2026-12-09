// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import './obsidian-dom';
import { makeMockView, pointerEvent } from './add-menu-helpers';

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
const { ADD_KIND_ATTR } = await import('../../src/view/drag-add-menu');
const { LINE_ATTR } = await import('../../src/view/render-list');

const makeView = (md: string) => makeMockView(buildNewItemButton, md, null, () => undefined);

const rect = (top: number, height = 40, width = 200): DOMRect => ({
	left: 0,
	right: width,
	top,
	bottom: top + height,
	width,
	height,
	x: 0,
	y: top,
	toJSON: () => ({}),
});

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

	test('desktop pointer drag of New heading, New text and New item shuffles rows and drops at the aimed row; New list is not draggable', async () => {
		const ctx = makeView('## Section\n- [ ] One\n- [ ] Two\n');
		cleanup = ctx.cleanup;
		ctx.view.listScrollEl.getBoundingClientRect = () => rect(0, 200);
		const row1 = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row1.getBoundingClientRect = () => rect(0, 40);
		const row2 = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '2' } });
		row2.getBoundingClientRect = () => rect(40, 40);
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const pills = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'));
		expect(pills.find((el) => el.textContent === 'New list')!.getAttribute(ADD_KIND_ATTR)).toBeNull();
		expect(pills.find((el) => el.textContent === 'New heading')!.getAttribute(ADD_KIND_ATTR)).toBe('heading');
		expect(pills.find((el) => el.textContent === 'New text')!.getAttribute(ADD_KIND_ATTR)).toBe('text');

		const headingPill = pills.find((el) => el.textContent === 'New heading')!;
		headingPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', pointerId: 1, clientX: 180, clientY: 160 }));
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 80, clientY: 30 }));
		expect(headingPill.hasClass('princelists-new-item-lifted')).toBe(true);
		expect(menuEl.hasClass('princelists-add-menu-dragging')).toBe(true);
		expect(row2.style.getPropertyValue('--princelists-shift-y')).toBe('40px');
		window.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', pointerId: 1, clientX: 80, clientY: 30 }));
		expect(state.addedHeadings).toEqual([{ afterItem: 1 }]);
		// The shift holds across the async insert so the list doesn't flash/jump before the new row renders.
		expect(row2.style.getPropertyValue('--princelists-shift-y')).toBe('40px');
		vi.advanceTimersByTime(600);
		expect(row2.style.getPropertyValue('--princelists-shift-y')).toBe('');
		expect(menuEl.hidden).toBe(true);
		expect(menuEl.hasClass('princelists-add-menu-dragging')).toBe(false);

		// A DOM re-render clears the committed shift immediately via MutationObserver without waiting for the failsafe timeout.
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const headingPill2 = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading')!;
		headingPill2.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', pointerId: 10, clientX: 180, clientY: 160 }));
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 10, clientX: 80, clientY: 30 }));
		window.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', pointerId: 10, clientX: 80, clientY: 30 }));
		expect(row2.style.getPropertyValue('--princelists-shift-y')).toBe('40px');
		ctx.view.listScrollEl.createDiv({ cls: 'princelists-heading' });
		await Promise.resolve();
		expect(row2.style.getPropertyValue('--princelists-shift-y')).toBe('');

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const textPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New text')!;
		textPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', pointerId: 2, clientX: 180, clientY: 160 }));
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 2, clientX: 80, clientY: 30 }));
		window.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', pointerId: 2, clientX: 80, clientY: 30 }));
		expect(state.openedTexts).toEqual([{ afterItem: 1 }]);

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const itemPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New item')!;
		itemPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', pointerId: 3, clientX: 180, clientY: 160 }));
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 3, clientX: 80, clientY: 30 }));
		window.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', pointerId: 3, clientX: 80, clientY: 30 }));
		expect(state.addedItems).toEqual([1]);
	});

	test('closing the menu with Escape during an active desktop drag cancels drag state', () => {
		const ctx = makeView('## Section\n- [ ] One\n- [ ] Two\n');
		cleanup = ctx.cleanup;
		ctx.view.listScrollEl.getBoundingClientRect = () => rect(0, 200);
		const row1 = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row1.getBoundingClientRect = () => rect(0, 40);
		const row2 = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '2' } });
		row2.getBoundingClientRect = () => rect(40, 40);
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const headingPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading')!;

		headingPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', pointerId: 1, clientX: 180, clientY: 160 }));
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 80, clientY: 30 }));
		expect(menuEl.hasClass('princelists-add-menu-dragging')).toBe(true);
		expect(row2.style.getPropertyValue('--princelists-shift-y')).toBe('40px');

		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(menuEl.hidden).toBe(true);
		expect(menuEl.hasClass('princelists-add-menu-dragging')).toBe(false);
		expect(row2.style.getPropertyValue('--princelists-shift-y')).toBe('');
	});

	test('desktop drag clears aim off list and drops onto an empty list', () => {
		const ctx = makeView('## Section\n- [ ] One\n');
		cleanup = ctx.cleanup;
		ctx.view.listScrollEl.getBoundingClientRect = () => rect(0, 200);
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => rect(0, 40);
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const headingPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading')!;

		headingPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', pointerId: 1, clientX: 180, clientY: 160 }));
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 80, clientY: 30 }));
		const slot = ctx.view.listScrollEl.querySelector<HTMLElement>('.princelists-drop-slot');
		expect(slot?.hasClass('is-visible')).toBe(true);

		// Dragging outside the list bounds clears aim and adds nothing on release.
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 250, clientY: 100 }));
		expect(slot?.hasClass('is-visible')).toBe(false);
		window.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', pointerId: 1, clientX: 250, clientY: 100 }));
		expect(ctx.view.listScrollEl.querySelector('.princelists-drop-slot')).toBeNull();
		expect(state.addedHeadings).toEqual([]);

		// Dropping onto an empty list (no shown rows) inserts at top.
		row.remove();
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const emptyHeadingPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading')!;
		emptyHeadingPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', pointerId: 2, clientX: 180, clientY: 160 }));
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 2, clientX: 80, clientY: 20 }));
		window.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', pointerId: 2, clientX: 80, clientY: 20 }));
		expect(state.addedHeadings).toEqual(['top']);
	});

	test('mobile touch drag swallows trailing click on cancel and re-aims on pointerup without double inserting', () => {
		state.isMobile = true;
		const ctx = makeView('## Section\n- [ ] One\n');
		cleanup = ctx.cleanup;
		ctx.button.setPointerCapture = () => undefined;
		ctx.view.listScrollEl.getBoundingClientRect = () => rect(0, 200, 300);
		const headingRow = ctx.view.listScrollEl.createDiv({ cls: 'princelists-heading', attr: { [LINE_ATTR]: '0' } });
		headingRow.getBoundingClientRect = () => rect(0, 40, 300);
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => rect(40, 40, 300);

		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 250, clientY: 180 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;
		expect(menuEl.hasClass('princelists-is-mobile')).toBe(true);
		const headingPill = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item')).find((el) => el.textContent === 'New heading')!;
		headingPill.setPointerCapture = () => undefined;

		// Canceling a touch drag keeps the menu open and swallows a trailing synthetic click.
		headingPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 220, clientY: 120 }));
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'touch', pointerId: 2, clientX: 100, clientY: 70 }));
		expect(headingPill.hasClass('princelists-new-item-lifted')).toBe(true);
		expect(menuEl.hasClass('princelists-add-menu-dragging')).toBe(true);
		expect(ctx.view.listScrollEl.querySelector('.princelists-drop-slot')?.hasClass('is-visible')).toBe(true);
		window.dispatchEvent(pointerEvent('pointercancel', { pointerType: 'touch', pointerId: 2 }));
		headingPill.click();
		expect(menuEl.hidden).toBe(false);
		expect(headingPill.hasClass('princelists-new-item-lifted')).toBe(false);
		expect(ctx.view.listScrollEl.querySelector('.princelists-drop-slot')).toBeNull();
		expect(state.addedHeadings).toEqual([]);

		// Completing a touch drag re-aims on pointerup and ignores any trailing click.
		headingPill.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 3, clientX: 220, clientY: 120 }));
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'touch', pointerId: 3, clientX: 100, clientY: 70 }));
		window.dispatchEvent(pointerEvent('pointerup', { pointerType: 'touch', pointerId: 3, clientX: 100, clientY: 45 }));
		headingPill.click();
		expect(menuEl.hidden).toBe(true);
		expect(state.addedHeadings).toEqual([{ underHeading: 0 }]);
	});

	test('dropping the dragged "+" over the bottom-right cancel zone cancels without creating an item', () => {
		const ctx = makeView('## Section\n- [ ] One\n');
		cleanup = ctx.cleanup;
		ctx.view.listScrollEl.getBoundingClientRect = () => rect(0, 200, 300);
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => rect(0, 40, 300);

		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', pointerId: 1, clientX: 260, clientY: 170 }));
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 100, clientY: 20 }));

		const cancelEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-drag-cancel');
		expect(cancelEl).not.toBeNull();
		cancelEl!.getBoundingClientRect = () => ({ left: 240, right: 288, top: 140, bottom: 188, width: 48, height: 48, x: 240, y: 140, toJSON: () => ({}) });
		const slot = ctx.view.listScrollEl.querySelector<HTMLElement>('.princelists-drop-slot');
		expect(slot?.hasClass('is-visible')).toBe(true);

		// Move back into the bottom-right "×" cancel zone.
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 260, clientY: 165 }));
		expect(cancelEl!.hasClass('is-active')).toBe(true);
		expect(slot?.hasClass('is-visible')).toBe(false);

		window.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', pointerId: 1, clientX: 260, clientY: 165 }));
		expect(ctx.view.containerEl.querySelector('.princelists-drag-cancel')).toBeNull();
		expect(state.addedItems).toEqual([]);
	});

	test('desktop hold on "+" opens the speed-dial menu and moving the mouse afterward does not start a "+" drag', () => {
		const ctx = makeView('## Section\n- [ ] One\n');
		cleanup = ctx.cleanup;
		ctx.view.listScrollEl.getBoundingClientRect = () => rect(0, 200, 300);
		const row = ctx.view.listScrollEl.createDiv({ cls: 'princelists-item', attr: { [LINE_ATTR]: '1' } });
		row.getBoundingClientRect = () => rect(0, 40, 300);

		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', pointerId: 1, clientX: 260, clientY: 170 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);

		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;
		expect(menuEl.hidden).toBe(false);

		// Sliding the pointer up toward a speed-dial pill before releasing must not lift "+" or open a cancel zone.
		window.dispatchEvent(pointerEvent('pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 260, clientY: 120 }));
		expect(ctx.button.hasClass('princelists-new-item-lifted')).toBe(false);
		expect(ctx.view.containerEl.querySelector('.princelists-drag-cancel')).toBeNull();
		expect(ctx.view.listScrollEl.querySelector('.princelists-drop-slot')).toBeNull();

		window.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', pointerId: 1, clientX: 260, clientY: 120 }));
		expect(state.addedItems).toEqual([]);
	});
});
