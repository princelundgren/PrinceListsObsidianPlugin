// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import { RowSelection } from '../../src/core/selection';
import type { PrinceListView } from '../../src/view/list-view';

const mocks = vi.hoisted(() => ({
	closeCard: vi.fn(),
	syncButtons: vi.fn(),
}));

vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Keymap: { isModifier: () => false },
	Modal: class {},
	Platform: { isDesktop: true, isMobile: false, isMacOS: true },
	Scope: class {},
}));

vi.mock('../../src/obsidian/marker', () => ({ isListText: () => true }));
vi.mock('../../src/view/add-button', () => ({ addItem: vi.fn(), newItem: vi.fn() }));
vi.mock('../../src/view/card', () => ({ CARD_CLASS: 'princelists-card', closeCard: mocks.closeCard }));
vi.mock('../../src/view/date-selector', () => ({ isInDateSelector: () => false }));
vi.mock('../../src/view/filter', () => ({ openFilter: vi.fn() }));
vi.mock('../../src/view/format', () => ({ applyFormat: vi.fn() }));
vi.mock('../../src/view/keyboard-nav', () => ({ duplicateFromKeyboard: vi.fn(), selectAllFromKeyboard: vi.fn() }));
vi.mock('../../src/view/list-buttons', () => ({ syncButtons: mocks.syncButtons }));
vi.mock('../../src/view/notes-blocks', () => ({ eventInDrawnListBlock: () => false }));
vi.mock('../../src/view/tags-popover', () => ({ isInTagsPopover: () => false }));
vi.mock('../../src/view/undo', () => ({ redoKey: vi.fn(), undoKey: vi.fn() }));

const { clearSelection, selectAllShown } = await import('../../src/view/select');
const { extendSelectionAndSync } = await import('../../src/view/keys');

function makeView() {
	const containerEl = document.body.createDiv({ cls: 'princelists-view' });
	const contentEl = containerEl.createDiv({ cls: 'princelists-content' });
	const listScrollEl = contentEl.createDiv({ cls: 'princelists-scroll', attr: { tabindex: -1 } });
	const listSizerEl = listScrollEl.createDiv({ cls: 'princelists-sizer' });
	const ul = listSizerEl.createEl('ul', { cls: 'princelists-items' });
	const editing = new ListEditing(() => 3);
	const selection = new RowSelection(editing);

	const state: { card: { el: HTMLElement } | null; selected: number | null } = {
		card: null,
		selected: null,
	};

	const view = {
		containerEl,
		contentEl,
		listScrollEl,
		listSizerEl,
		selectionRowsEl: listScrollEl,
		selectionFocusEl: listScrollEl,
		onSelectionChange: mocks.syncButtons,
		editing,
		selection,
		selecting: false,
		get card() {
			return state.card;
		},
		get selected() {
			return state.selected;
		},
		text: '',
	} as unknown as PrinceListView;

	return { view, ul, listScrollEl, state };
}

describe('selectAllShown', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		document.body.empty();
	});

	test('selects shown items and headings, ignoring text rows, and honors focusContainer', () => {
		const { view, ul, listScrollEl } = makeView();
		ul.createEl('li', { cls: 'princelists-item', attr: { 'data-princelists-line': 3 } });
		ul.createEl('li', { cls: 'princelists-text', attr: { 'data-princelists-line': 4 } });
		ul.createEl('h2', { cls: 'princelists-heading', attr: { 'data-princelists-line': 5 } });

		expect(selectAllShown(view, false)).toBe(true);
		expect(view.selecting).toBe(true);
		expect(view.selection.lines()).toEqual([3, 5]);
		expect(document.activeElement).not.toBe(listScrollEl);

		expect(selectAllShown(view, true)).toBe(true);
		expect(document.activeElement).toBe(listScrollEl);
	});

	test('closes an open card before reading selectable rows so a vanishing card is not selected', () => {
		const { view, ul, state } = makeView();
		ul.createEl('li', { cls: 'princelists-item', attr: { 'data-princelists-line': 3 } });
		const cardEl = ul.createEl('li', { cls: 'princelists-card', attr: { 'data-princelists-line': 4 } });
		state.card = { el: cardEl };
		state.selected = 4;
		mocks.closeCard.mockImplementationOnce(() => {
			cardEl.remove();
			state.card = null;
			state.selected = null;
		});

		expect(selectAllShown(view, false)).toBe(true);
		expect(mocks.closeCard).toHaveBeenCalledWith(view);
		expect(view.selection.lines()).toEqual([3]);
	});

	test('restores list focus when closing a vanishing card leaves no selectable rows', () => {
		const { view, ul, listScrollEl, state } = makeView();
		const cardEl = ul.createEl('li', { cls: 'princelists-card', attr: { 'data-princelists-line': 3 } });
		const input = cardEl.createEl('input');
		input.focus();
		state.card = { el: cardEl };
		state.selected = 3;
		mocks.closeCard.mockImplementationOnce(() => {
			cardEl.remove();
			state.card = null;
			state.selected = null;
		});

		expect(selectAllShown(view, false)).toBe(false);
		expect(view.selecting).toBe(false);
		expect(view.selection.size).toBe(0);
		expect(document.activeElement).toBe(listScrollEl);
	});

	test('returns false without focusing when there are no selectable rows and no open card', () => {
		const { view, listScrollEl } = makeView();

		expect(selectAllShown(view, true)).toBe(false);
		expect(view.selecting).toBe(false);
		expect(document.activeElement).not.toBe(listScrollEl);
	});
});

describe('extendSelectionAndSync', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		document.body.empty();
	});

	test('seeds the selection anchor from a focused row when anchor is null or cleared', () => {
		const { view, ul } = makeView();
		const item1 = ul.createEl('li', { cls: 'princelists-item', attr: { 'data-princelists-line': 3, tabindex: 0 } });
		const item2 = ul.createEl('li', { cls: 'princelists-item', attr: { 'data-princelists-line': 4, tabindex: -1 } });

		item1.focus();
		expect(view.selection.anchor).toBeNull();
		expect(extendSelectionAndSync(view, 1)).toBe(true);
		expect(view.selection.lines()).toEqual([3, 4]);
		expect(document.activeElement).toBe(item2);

		// Clearing selection resets anchor to null; Shift+ArrowUp from item2 still works
		clearSelection(view);
		item2.focus();
		expect(view.selection.anchor).toBeNull();
		expect(extendSelectionAndSync(view, -1)).toBe(true);
		expect(view.selection.lines()).toEqual([3, 4]);
		expect(document.activeElement).toBe(item1);
	});
});
