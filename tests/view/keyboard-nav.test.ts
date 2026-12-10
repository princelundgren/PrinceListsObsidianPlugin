// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CollapsedHeadings } from '../../src/core/collapsed';
import { ListEditing } from '../../src/core/editing';
import { RowSelection } from '../../src/core/selection';
import type { PrinceListView } from '../../src/view/list-view';

const mocks = vi.hoisted(() => ({
	openCard: vi.fn(),
	openHeadingField: vi.fn(),
	openTextEditor: vi.fn(),
	openRowMenuAt: vi.fn(() => true),
	queueTick: vi.fn(),
	queueDrop: vi.fn(),
	deleteItemAt: vi.fn(),
	deleteHeadingAt: vi.fn(),
	deleteTextAt: vi.fn(),
	deleteSelection: vi.fn(),
	duplicateItems: vi.fn(),
	duplicateSection: vi.fn(),
	duplicateText: vi.fn(),
	toggleSelectionTick: vi.fn(),
	selectAllShown: vi.fn(() => true),
	clearSelection: vi.fn(),
	notice: vi.fn(),
}));

vi.mock('obsidian', () => ({
	Notice: class {
		constructor(message: string) {
			mocks.notice(message);
		}
	},
	Platform: { isDesktop: true, isMobile: false },
}));
vi.mock('../../src/obsidian/marker', () => ({ contentStartLine: () => 3, isListText: () => true }));
vi.mock('../../src/view/card', () => ({ CARD_CLASS: 'princelists-card', openCard: mocks.openCard }));
vi.mock('../../src/view/card-repeat', () => ({ isInRepeatPopover: () => false }));
vi.mock('../../src/view/date-selector', () => ({ isInDateSelector: () => false }));
vi.mock('../../src/view/delete', () => ({
	deleteItemAt: mocks.deleteItemAt,
	deleteHeadingAt: mocks.deleteHeadingAt,
	deleteTextAt: mocks.deleteTextAt,
}));
vi.mock('../../src/view/heading-field', () => ({ openHeadingField: mocks.openHeadingField }));
vi.mock('../../src/view/menus', () => ({ openRowMenuAt: mocks.openRowMenuAt }));
vi.mock('../../src/view/move', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../../src/view/move')>();
	return { ...actual, queueDrop: mocks.queueDrop };
});
vi.mock('../../src/view/select', () => ({
	clearSelection: mocks.clearSelection,
	selectAllShown: mocks.selectAllShown,
}));
vi.mock('../../src/view/selection-menu', () => ({
	deleteSelection: mocks.deleteSelection,
	duplicateItems: mocks.duplicateItems,
	duplicateText: mocks.duplicateText,
	toggleSelectionTick: mocks.toggleSelectionTick,
}));
vi.mock('../../src/view/section-clip-actions', () => ({
	duplicateSection: mocks.duplicateSection,
}));
vi.mock('../../src/view/tags-popover', () => ({ isInTagsPopover: () => false }));
vi.mock('../../src/view/text-editor', () => ({ openTextEditor: mocks.openTextEditor }));
vi.mock('../../src/view/tick', () => ({ queueTick: mocks.queueTick }));

const { duplicateFromKeyboard, handleRowKeyDown, selectAllFromKeyboard } = await import('../../src/view/keyboard-nav');
const { captureRowFocus, restoreRowFocus, syncRovingTabIndex } = await import('../../src/view/row-focus');

function makeView() {
	const contentEl = document.body.createDiv({ cls: 'princelists-content' });
	const listScrollEl = contentEl.createDiv({ cls: 'princelists-scroll', attr: { tabindex: -1 } });
	const listSizerEl = listScrollEl.createDiv({ cls: 'princelists-sizer' });
	const editing = new ListEditing(() => 3);
	editing.text = '---\nprincelists: true\n---\n- [ ] Milk\n## Kitchen\n- [ ] Bread\nA note paragraph\n';
	const selection = new RowSelection(editing);
	const collapsed = new CollapsedHeadings(editing);

	const ul1 = listSizerEl.createEl('ul', { cls: 'princelists-items' });
	const item1 = ul1.createEl('li', { cls: 'princelists-item', attr: { 'data-princelists-line': 3 } });
	const box1 = item1.createEl('input', { cls: 'princelists-checkbox', type: 'checkbox' });
	const link1 = item1.createEl('a', { text: 'Link 1', attr: { href: '#' } });

	const heading = listSizerEl.createDiv({ cls: 'princelists-heading', attr: { 'data-princelists-line': 4 } });
	const collapseBtn = heading.createEl('button', { cls: 'princelists-collapse' });

	const ul2 = listSizerEl.createEl('ul', { cls: 'princelists-items' });
	const item2 = ul2.createEl('li', { cls: 'princelists-item', attr: { 'data-princelists-line': 5 } });
	item2.createEl('input', { cls: 'princelists-checkbox', type: 'checkbox' });
	const link2 = item2.createEl('a', { text: 'Link 2', attr: { href: '#' } });

	const textRow = listSizerEl.createDiv({ cls: 'princelists-text', attr: { 'data-princelists-line': 6 } });

	const render = vi.fn();
	const view = {
		contentEl,
		listScrollEl,
		listSizerEl,
		editing,
		selection,
		collapsed,
		text: editing.text,
		activeRow: null,
		card: null,
		textEditor: null,
		headingField: null,
		shownMenu: null,
		render,
	} as unknown as PrinceListView;

	return { view, item1, box1, link1, heading, collapseBtn, item2, link2, textRow, render };
}

function key(target: HTMLElement, k: string, init: KeyboardEventInit = {}): KeyboardEvent {
	const evt = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
	target.dispatchEvent(evt);
	return evt;
}

describe('roving focus and keyboard navigation', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		document.body.empty();
	});

	test('syncRovingTabIndex keeps one row tabbable and takes checkboxes, collapse buttons and inactive links out of Tab order', () => {
		const { view, item1, box1, link1, heading, collapseBtn, item2, link2, textRow } = makeView();
		syncRovingTabIndex(view);

		expect(item1.getAttribute('tabindex')).toBe('0');
		expect(heading.getAttribute('tabindex')).toBe('-1');
		expect(item2.getAttribute('tabindex')).toBe('-1');
		expect(textRow.getAttribute('tabindex')).toBe('-1');
		expect(box1.getAttribute('tabindex')).toBe('-1');
		expect(collapseBtn.getAttribute('tabindex')).toBe('-1');
		expect(link1.hasAttribute('tabindex')).toBe(false);
		expect(link2.getAttribute('tabindex')).toBe('-1');
	});

	test('ArrowDown, ArrowUp, Home and End move focus across items, headings and text blocks and update anchor', () => {
		const { view, item1, heading, item2, textRow } = makeView();
		syncRovingTabIndex(view);
		item1.focus();

		expect(handleRowKeyDown(view, key(item1, 'ArrowDown'))).toBe(true);
		expect(document.activeElement).toBe(heading);
		expect(view.selection.anchor).toBe(4);
		expect(heading.getAttribute('tabindex')).toBe('0');
		expect(item1.getAttribute('tabindex')).toBe('-1');

		expect(handleRowKeyDown(view, key(heading, 'End'))).toBe(true);
		expect(document.activeElement).toBe(textRow);

		expect(handleRowKeyDown(view, key(textRow, 'ArrowUp'))).toBe(true);
		expect(document.activeElement).toBe(item2);
		expect(view.selection.anchor).toBe(5);

		expect(handleRowKeyDown(view, key(item2, 'Home'))).toBe(true);
		expect(document.activeElement).toBe(item1);
	});

	test('Enter opens card on item, renames heading, edits text block, and no-ops while multi-selecting', () => {
		const { view, item1, heading, textRow } = makeView();
		syncRovingTabIndex(view);

		handleRowKeyDown(view, key(item1, 'Enter'));
		expect(mocks.openCard).toHaveBeenCalledWith(view, 3, true);

		handleRowKeyDown(view, key(heading, 'Enter'));
		expect(mocks.openHeadingField).toHaveBeenCalledWith(view, 4);

		handleRowKeyDown(view, key(textRow, 'Enter'));
		expect(mocks.openTextEditor).toHaveBeenCalledWith(view, textRow);

		view.selection.selectAll([3, 4, 5]);
		mocks.openCard.mockClear();
		handleRowKeyDown(view, key(item1, 'Enter'));
		expect(mocks.openCard).not.toHaveBeenCalled();
	});

	test('Space ticks an item, toggles heading collapse, or ticks the selection', () => {
		const { view, item1, heading, textRow, render } = makeView();
		syncRovingTabIndex(view);

		handleRowKeyDown(view, key(item1, ' '));
		expect(mocks.queueTick).toHaveBeenCalledWith(view, item1);

		handleRowKeyDown(view, key(heading, ' '));
		expect(view.collapsed.lines().has(4)).toBe(true);
		expect(render).toHaveBeenCalled();

		const textEvt = key(textRow, ' ');
		expect(handleRowKeyDown(view, textEvt)).toBe(true);
		expect(textEvt.defaultPrevented).toBe(true);

		view.selection.selectAll([3, 5]);
		handleRowKeyDown(view, key(item1, ' '));
		expect(mocks.toggleSelectionTick).toHaveBeenCalledWith(view);
	});

	test('ArrowLeft collapses and ArrowRight expands a focused heading', () => {
		const { view, heading, render } = makeView();
		syncRovingTabIndex(view);

		expect(handleRowKeyDown(view, key(heading, 'ArrowRight'))).toBe(false);
		expect(handleRowKeyDown(view, key(heading, 'ArrowLeft'))).toBe(true);
		expect(view.collapsed.lines().has(4)).toBe(true);
		expect(render).toHaveBeenCalledTimes(1);

		expect(handleRowKeyDown(view, key(heading, 'ArrowLeft'))).toBe(false);
		expect(handleRowKeyDown(view, key(heading, 'ArrowRight'))).toBe(true);
		expect(view.collapsed.lines().has(4)).toBe(false);
		expect(render).toHaveBeenCalledTimes(2);
	});

	test('Shift+F10 and ContextMenu open the focused row menu', () => {
		const { view, heading, item2 } = makeView();
		syncRovingTabIndex(view);

		expect(handleRowKeyDown(view, key(heading, 'F10', { shiftKey: true }))).toBe(true);
		expect(mocks.openRowMenuAt).toHaveBeenCalledWith(view, heading);

		expect(handleRowKeyDown(view, key(item2, 'ContextMenu'))).toBe(true);
		expect(mocks.openRowMenuAt).toHaveBeenCalledWith(view, item2);
	});

	test('Alt+ArrowUp and Alt+ArrowDown reorder rows via queueDrop', () => {
		const { view, item2 } = makeView();
		syncRovingTabIndex(view);

		expect(handleRowKeyDown(view, key(item2, 'ArrowUp', { altKey: true }))).toBe(true);
		expect(mocks.queueDrop).toHaveBeenCalledTimes(1);
		expect(mocks.queueDrop.mock.calls[0]?.[1]).toBe(5);
	});

	test('Alt+ArrowUp shows a notice and skips queueDrop while a view-only sort is active', () => {
		const { view, item2 } = makeView();
		view.sortBy = 'alpha';
		syncRovingTabIndex(view);

		expect(handleRowKeyDown(view, key(item2, 'ArrowUp', { altKey: true }))).toBe(true);
		expect(mocks.queueDrop).not.toHaveBeenCalled();
		expect(mocks.notice).toHaveBeenCalledWith('Clear sort to reorder items.');
	});

	test('Backspace and Delete delete the focused row or selection', () => {
		const { view, item1, heading, textRow } = makeView();
		syncRovingTabIndex(view);

		handleRowKeyDown(view, key(item1, 'Backspace'));
		expect(mocks.deleteItemAt).toHaveBeenCalledWith(view, 3);

		handleRowKeyDown(view, key(heading, 'Delete'));
		expect(mocks.deleteHeadingAt).toHaveBeenCalledWith(view, 4);

		handleRowKeyDown(view, key(textRow, 'Backspace'));
		expect(mocks.deleteTextAt).toHaveBeenCalledWith(view, 6);

		view.selection.selectAll([3, 5]);
		handleRowKeyDown(view, key(item1, 'Delete'));
		expect(mocks.deleteSelection).toHaveBeenCalledWith(view);
	});

	test('Mod+A selects all and Mod+D duplicates, while passing through inside text fields', () => {
		const { view, heading, item1, textRow } = makeView();
		syncRovingTabIndex(view);

		expect(selectAllFromKeyboard(view, key(item1, 'a', { metaKey: true }))).toBe(false);
		expect(mocks.selectAllShown).toHaveBeenCalledWith(view, false);

		expect(duplicateFromKeyboard(view, key(item1, 'd', { metaKey: true }))).toBe(false);
		expect(mocks.duplicateItems).toHaveBeenCalledWith(view, [3]);

		expect(duplicateFromKeyboard(view, key(textRow, 'd', { metaKey: true }))).toBe(false);
		expect(mocks.duplicateText).toHaveBeenCalledWith(view, 6);

		expect(duplicateFromKeyboard(view, key(heading, 'd', { metaKey: true }))).toBe(false);
		expect(mocks.duplicateSection).toHaveBeenCalledWith(view, 4);

		const input = document.body.createEl('textarea');
		expect(selectAllFromKeyboard(view, key(input, 'a', { metaKey: true }))).toBe(true);
		expect(duplicateFromKeyboard(view, key(input, 'd', { metaKey: true }))).toBe(true);
	});

	test('captureRowFocus and restoreRowFocus preserve focus across redraws and fall back when a row disappears', () => {
		const { view, item2, textRow } = makeView();
		syncRovingTabIndex(view, item2);
		item2.focus();

		const snap = captureRowFocus(view);
		expect(snap).toEqual({ hadFocus: true, index: 2 });

		// Simulate delete: ListEditing maps activeRow to null and shiftLines clears data-princelists-line
		if (view.activeRow) view.activeRow.line = null;
		item2.removeAttribute('data-princelists-line');
		const deleteSnap = captureRowFocus(view);
		expect(deleteSnap).toEqual({ hadFocus: true, index: 2 });
		item2.remove();
		restoreRowFocus(view, deleteSnap);
		expect(document.activeElement).toBe(textRow);
	});

	test('captureRowFocus does not clobber ListEditing-mapped activeRow with stale pre-redraw DOM lines', () => {
		const { view, item1, item2 } = makeView();
		syncRovingTabIndex(view);
		item1.focus();
		// Simulate ListEditing moving item1 from line 3 to line 5 before redraw updates DOM attributes
		if (view.activeRow) view.activeRow.line = 5;
		const snap = captureRowFocus(view);
		expect(snap.hadFocus).toBe(true);
		expect(view.activeRow?.line).toBe(5);

		item1.remove();
		restoreRowFocus(view, snap);
		expect(document.activeElement).toBe(item2);
	});

	test('selection shortcuts work when focus sits on listScrollEl', () => {
		const { view, item1 } = makeView();
		syncRovingTabIndex(view);
		view.selection.selectAll([3, 5]);
		view.listScrollEl.focus();

		expect(handleRowKeyDown(view, key(view.listScrollEl, ' '))).toBe(true);
		expect(mocks.toggleSelectionTick).toHaveBeenCalledWith(view);

		expect(handleRowKeyDown(view, key(view.listScrollEl, 'F10', { shiftKey: true }))).toBe(true);
		expect(mocks.openRowMenuAt).toHaveBeenCalledWith(view, item1);

		expect(handleRowKeyDown(view, key(view.listScrollEl, 'Delete'))).toBe(true);
		expect(mocks.deleteSelection).toHaveBeenCalledWith(view);
	});

	test('Enter on a Tab-focused inline link inside a row does not open the card', () => {
		const { view, link1 } = makeView();
		syncRovingTabIndex(view);
		link1.focus();

		const evt = key(link1, 'Enter');
		expect(handleRowKeyDown(view, evt)).toBe(false);
		expect(evt.defaultPrevented).toBe(false);
		expect(mocks.openCard).not.toHaveBeenCalled();
	});

	test('ArrowLeft and ArrowRight do nothing on a heading while multi-selecting', () => {
		const { view, heading, render } = makeView();
		syncRovingTabIndex(view);
		view.selection.selectAll([3, 4]);

		expect(handleRowKeyDown(view, key(heading, 'ArrowLeft'))).toBe(false);
		expect(render).not.toHaveBeenCalled();
	});

	test('Mod+A and Mod+D ignore IME composition, open menus, and selections containing headings', () => {
		const { view, item1 } = makeView();
		syncRovingTabIndex(view);

		expect(selectAllFromKeyboard(view, key(item1, 'a', { metaKey: true, isComposing: true }))).toBe(true);
		expect(duplicateFromKeyboard(view, key(item1, 'd', { metaKey: true, isComposing: true }))).toBe(true);

		view.shownMenu = {} as PrinceListView['shownMenu'];
		expect(selectAllFromKeyboard(view, key(item1, 'a', { metaKey: true }))).toBe(true);
		expect(duplicateFromKeyboard(view, key(item1, 'd', { metaKey: true }))).toBe(true);
		view.shownMenu = null;

		view.selection.selectAll([3, 4, 5]);
		expect(duplicateFromKeyboard(view, key(item1, 'd', { metaKey: true }))).toBe(true);
		expect(mocks.duplicateItems).not.toHaveBeenCalled();
	});

	test('activeSelectedRow and selectAllFromKeyboard skip unselected activeRow', () => {
		const { view, item1, item2, textRow } = makeView();
		syncRovingTabIndex(view, item1);
		view.selection.toggle(5);
		view.listScrollEl.focus();

		// activeRow is item1 (line 3, unselected), but selection is item2 (line 5)
		expect(handleRowKeyDown(view, key(view.listScrollEl, 'F10', { shiftKey: true }))).toBe(true);
		expect(mocks.openRowMenuAt).toHaveBeenCalledWith(view, item2);

		// Even when focus sits directly on unselected item1, Shift+F10 targets selected item2
		mocks.openRowMenuAt.mockClear();
		item1.focus();
		expect(handleRowKeyDown(view, key(item1, 'F10', { shiftKey: true }))).toBe(true);
		expect(mocks.openRowMenuAt).toHaveBeenCalledWith(view, item2);

		// activeRow is a text block (line 6, unselected); Mod+A must focus a selected row instead
		syncRovingTabIndex(view, textRow);
		mocks.selectAllShown.mockImplementationOnce(() => {
			view.selection.selectAll([3, 4, 5]);
			return true;
		});
		expect(selectAllFromKeyboard(view, key(textRow, 'a', { metaKey: true }))).toBe(false);
		expect(document.activeElement).toBe(item1);
	});

	test('ArrowUp from listScrollEl with no anchor focuses the last shown row, and IME composition is ignored', () => {
		const { view, textRow } = makeView();
		syncRovingTabIndex(view);
		view.listScrollEl.focus();

		expect(handleRowKeyDown(view, key(view.listScrollEl, 'ArrowUp', { isComposing: true }))).toBe(false);
		expect(document.activeElement).toBe(view.listScrollEl);

		expect(handleRowKeyDown(view, key(view.listScrollEl, 'ArrowUp'))).toBe(true);
		expect(document.activeElement).toBe(textRow);
	});

	test('row shortcuts do not fire while the floating + speed-dial menu is open', () => {
		const { view, item1 } = makeView();
		view.addMenu = { isOpen: () => true } as unknown as typeof view.addMenu;
		syncRovingTabIndex(view, item1);
		item1.focus();

		expect(handleRowKeyDown(view, key(item1, 'Backspace'))).toBe(false);
		expect(handleRowKeyDown(view, key(item1, ' '))).toBe(false);
		expect(handleRowKeyDown(view, key(item1, 'Enter'))).toBe(false);
		expect(selectAllFromKeyboard(view, key(item1, 'a', { metaKey: true }))).toBe(true);
		expect(duplicateFromKeyboard(view, key(item1, 'd', { metaKey: true }))).toBe(true);
		expect(mocks.deleteItemAt).not.toHaveBeenCalled();
		expect(mocks.queueTick).not.toHaveBeenCalled();
		expect(mocks.openCard).not.toHaveBeenCalled();
		expect(mocks.duplicateItems).not.toHaveBeenCalled();
	});

	test('syncRovingTabIndex falls back to the nearest shown row when the tracked row is hidden', () => {
		const { view, item1, heading, item2, textRow } = makeView();
		syncRovingTabIndex(view, heading);
		heading.remove();

		syncRovingTabIndex(view);
		expect(item2.getAttr('tabindex')).toBe('0');
		expect(item1.getAttr('tabindex')).toBe('-1');

		syncRovingTabIndex(view, textRow);
		textRow.remove();
		syncRovingTabIndex(view);
		expect(item2.getAttr('tabindex')).toBe('0');
	});

	test('gallery ArrowDown/ArrowUp move across rows by horizontal center, clamp on shorter rows, and step to headings', () => {
		const { view } = makeView();
		view.isGallery = () => true;
		view.listScrollEl.replaceChildren();
		const heading = view.listScrollEl.createEl('div', { cls: 'princelists-heading', attr: { 'data-princelists-line': '1' } });
		const ul = view.listScrollEl.createEl('ul', { cls: 'princelists-items' });
		const makeTile = (line: number, left: number, top: number) => {
			const el = ul.createEl('li', { cls: 'princelists-item princelists-gallery-tile', attr: { 'data-princelists-line': String(line) } });
			el.getBoundingClientRect = () => ({ left, top, right: left + 100, bottom: top + 100, width: 100, height: 100, x: left, y: top, toJSON: () => ({}) });
			return el;
		};
		heading.getBoundingClientRect = () => ({ left: 0, top: 0, right: 320, bottom: 30, width: 320, height: 30, x: 0, y: 0, toJSON: () => ({}) });
		const t1 = makeTile(2, 0, 40);
		const t2 = makeTile(3, 110, 40);
		const t3 = makeTile(4, 220, 40);
		const t4 = makeTile(5, 0, 150);

		syncRovingTabIndex(view, t3);
		t3.focus();
		// Moving down from column 3 onto a 1-item bottom row clamps to t4.
		expect(handleRowKeyDown(view, key(t3, 'ArrowDown'))).toBe(true);
		expect(document.activeElement).toBe(t4);
		// Moving up from t4 picks column 1 (t1) by closest horizontal center.
		expect(handleRowKeyDown(view, key(t4, 'ArrowUp'))).toBe(true);
		expect(document.activeElement).toBe(t1);
		// Moving up from top row steps onto the preceding heading.
		expect(handleRowKeyDown(view, key(t1, 'ArrowUp'))).toBe(true);
		expect(document.activeElement).toBe(heading);
		// Moving right from t1 focuses t2.
		t1.focus();
		expect(handleRowKeyDown(view, key(t1, 'ArrowRight'))).toBe(true);
		expect(document.activeElement).toBe(t2);
	});

	test('background tile shortcuts are blocked while a gallery modal overlay is connected', () => {
		const { view, item1 } = makeView();
		const overlay = document.body.createDiv({ cls: 'princelists-gallery-overlay' });
		const cardEl = overlay.createEl('li', { cls: 'princelists-item princelists-card' });
		view.card = { el: cardEl, overlay, editor: null, inserted: null, lostAt: null };
		syncRovingTabIndex(view, item1);
		item1.focus();

		expect(handleRowKeyDown(view, key(item1, 'Backspace'))).toBe(false);
		expect(handleRowKeyDown(view, key(item1, ' '))).toBe(false);
		expect(selectAllFromKeyboard(view, key(item1, 'a', { metaKey: true }))).toBe(true);
		expect(mocks.deleteItemAt).not.toHaveBeenCalled();
		expect(mocks.queueTick).not.toHaveBeenCalled();
	});
});
