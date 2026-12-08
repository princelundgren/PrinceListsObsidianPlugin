// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import './obsidian-dom';
import { itemLabels, makeMockView, pointerEvent } from './add-menu-helpers';

const state = vi.hoisted(() => ({
	isMobile: false,
	addedHeadings: [] as unknown[],
	openedTexts: [] as unknown[],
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
	setIcon: (el: HTMLElement, name: string) => el.setAttribute('data-icon', name),
	setTooltip: () => undefined,
}));

vi.mock('../../src/obsidian/marker', () => ({ contentStartLine: () => 0, isListText: () => true }));
vi.mock('../../src/view/card', () => ({
	closeCard: () => undefined,
	focusCardTitle: () => undefined,
	isNewEmptyItem: () => state.isNewEmpty,
	openCard: () => undefined,
}));
vi.mock('../../src/view/heading-field', () => ({ addHeading: (_v: unknown, place: unknown) => state.addedHeadings.push(place) }));
vi.mock('../../src/view/text-editor', () => ({ TEXT_ICON: 'pilcrow', openNewText: (_v: unknown, place: unknown) => state.openedTexts.push(place) }));
vi.mock('../../src/view/collapse', () => ({ expandFor: () => undefined }));
vi.mock('../../src/view/write', () => ({ enqueueAt: () => undefined, writePlanned: () => Promise.resolve(null) }));

const { buildNewItemButton, syncNewItemButton } = await import('../../src/view/add-button');
const { ADD_HOLD_MS } = await import('../../src/view/add-menu');

const makeView = (md: string, selected: number | null = null) =>
	makeMockView(buildNewItemButton, md, selected, () => {
		state.newLists++;
	});

describe('floating + speed-dial menu', () => {
	let cleanup: (() => void) | null = null;

	beforeEach(() => {
		vi.useFakeTimers();
		state.isMobile = false;
		state.addedHeadings = [];
		state.openedTexts = [];
		state.newLists = 0;
		state.isNewEmpty = false;
	});

	afterEach(() => {
		cleanup?.();
		cleanup = null;
		vi.useRealTimers();
	});

	test('right-click opens stacked options and clicking + again closes them', () => {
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
		Array.from(ctx.view.containerEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'))
			.find((el) => el.textContent === 'New heading')
			?.click();
		expect(state.addedHeadings).toEqual([{ afterItem: 0 }]);

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		Array.from(ctx.view.containerEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'))
			.find((el) => el.textContent === 'New text')
			?.click();
		expect(state.openedTexts).toEqual([{ afterItem: 0 }]);
	});

	test('mouse or pen hold opens the menu on any platform and swallows the release click; moving cancels hold', () => {
		state.isMobile = true;
		const ctx = makeView('- [ ] One\n');
		cleanup = ctx.cleanup;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'pen', clientX: 10, clientY: 10 }));
		ctx.button.dispatchEvent(pointerEvent('pointermove', { pointerType: 'pen', clientX: 20, clientY: 10 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		expect(menuEl.hidden).toBe(true);
		ctx.button.dispatchEvent(pointerEvent('pointerup', { pointerType: 'pen', clientX: 20, clientY: 10 }));

		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', clientX: 10, clientY: 10 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		expect(menuEl.hidden).toBe(false);
		ctx.button.dispatchEvent(pointerEvent('pointerup', { pointerType: 'mouse', clientX: 10, clientY: 10 }));
		ctx.button.click();
		expect(menuEl.hidden).toBe(false);
	});

	test('mobile touch hold opens the menu even after lostpointercapture, while moving starts a drag instead', () => {
		state.isMobile = true;
		const ctx = makeView('- [ ] One\n');
		cleanup = ctx.cleanup;
		ctx.button.setPointerCapture = () => undefined;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 10 }));
		ctx.button.dispatchEvent(pointerEvent('pointermove', { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 30 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		expect(menuEl.hidden).toBe(true);
		expect(ctx.button.hasClass('princelists-new-item-lifted')).toBe(true);
		ctx.button.dispatchEvent(pointerEvent('pointerup', { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 30 }));

		ctx.button.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 10, clientY: 10 }));
		vi.advanceTimersByTime(ADD_HOLD_MS);
		expect(menuEl.hidden).toBe(false);
		ctx.button.dispatchEvent(pointerEvent('lostpointercapture', { pointerType: 'touch', pointerId: 2 }));
		vi.advanceTimersByTime(10);
		ctx.button.dispatchEvent(pointerEvent('pointerup', { pointerType: 'touch', pointerId: 2, clientX: 10, clientY: 10 }));
		ctx.button.click();
		expect(menuEl.hidden).toBe(false);
	});

	test('ArrowUp on focused + opens the menu, keyboard navigation works without modifiers, and Escape restores focus', () => {
		const ctx = makeView('- [ ] One\n');
		cleanup = ctx.cleanup;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.focus();
		ctx.button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
		expect(menuEl.hidden).toBe(false);
		const items = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'));
		expect(document.activeElement).toBe(items[items.length - 1]);

		// Modified keys are ignored so OS/Obsidian shortcuts still work.
		const modified = new KeyboardEvent('keydown', { key: 'Home', metaKey: true, bubbles: true, cancelable: true });
		menuEl.dispatchEvent(modified);
		expect(modified.defaultPrevented).toBe(false);

		menuEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
		expect(document.activeElement).toBe(items[0]);

		menuEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
		expect(document.activeElement).toBe(items[1]);

		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(menuEl.hidden).toBe(true);
		expect(document.activeElement).toBe(ctx.button);
	});

	test('outside primary pointerdown closes, swallows clicks and prevents mousedown; right-click does not swallow', () => {
		const ctx = makeView('- [ ] One\n');
		cleanup = ctx.cleanup;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		ctx.view.listScrollEl.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', button: 2 }));
		expect(menuEl.hidden).toBe(true);
		expect(ctx.view.swallowNextClick).toBe(false);

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		ctx.view.listScrollEl.dispatchEvent(pointerEvent('pointerdown', { pointerType: 'mouse', button: 0 }));
		expect(menuEl.hidden).toBe(true);
		expect(ctx.view.swallowNextClick).toBe(true);
		const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
		ctx.view.listScrollEl.dispatchEvent(down);
		expect(down.defaultPrevented).toBe(true);
	});

	test('dismisses on Tab, outside focusin and syncNewItemButton, skips brand-new empty items, and recomputes on click', () => {
		state.isNewEmpty = true;
		const ctx = makeView('- [ ] \n', 0);
		cleanup = ctx.cleanup;
		const menuEl = ctx.view.containerEl.querySelector<HTMLElement>('.princelists-add-menu')!;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		expect(itemLabels(ctx.view.containerEl)).toEqual(['New list', 'New heading', 'New item']);

		ctx.button.focus();
		expect(menuEl.hidden).toBe(false);
		ctx.button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
		expect(menuEl.hidden).toBe(true);

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
		menuEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
		expect(menuEl.hidden).toBe(true);
		expect(document.activeElement).toBe(ctx.button);

		state.isNewEmpty = false;
		ctx.view.text = '## First\n- [ ] A\n';
		ctx.view.selected = null;
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		const outside = document.body.createEl('button');
		outside.focus();
		outside.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
		expect(menuEl.hidden).toBe(true);
		outside.remove();

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		ctx.view.selecting = true;
		syncNewItemButton(ctx.view as never);
		expect(menuEl.hidden).toBe(true);
		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		expect(menuEl.hidden).toBe(true);
		ctx.view.selecting = false;

		ctx.button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		ctx.view.text = 'Note\n\n## Shifted\n- [ ] A\n';
		Array.from(menuEl.querySelectorAll<HTMLButtonElement>('.princelists-add-menu-item'))
			.find((el) => el.textContent === 'New text')
			?.click();
		expect(state.openedTexts).toEqual([{ underHeading: 2 }]);
	});
});
