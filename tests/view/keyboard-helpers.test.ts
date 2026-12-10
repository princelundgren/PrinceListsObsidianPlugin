// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import { RowSelection } from '../../src/core/selection';
import type { PrinceListView } from '../../src/view/list-view';

const state = vi.hoisted(() => ({
	queueGroupAction: vi.fn(),
	hideCallbacks: [] as (() => void)[],
	showAtPosition: vi.fn(),
}));

vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	FuzzySuggestModal: class {},
	MarkdownView: class {},
	Modal: class {},
	Menu: class {
		addItem(cb: (item: unknown) => unknown): this {
			const item = {
				setTitle: () => item,
				setIcon: () => item,
				onClick: () => item,
			};
			cb(item);
			return this;
		}
		addSeparator(): this {
			return this;
		}
		onHide(cb: () => void): void {
			state.hideCallbacks.push(cb);
		}
		showAtPosition(...args: unknown[]): void {
			state.showAtPosition(...args);
		}
	},
	Platform: { isDesktop: true, isMobile: false },
}));

vi.mock('../../src/obsidian/marker', () => ({ contentStartLine: () => 3, isListText: () => true }));
vi.mock('../../src/view/add-button', () => ({ addItem: vi.fn() }));
vi.mock('../../src/view/delete', () => ({ deleteItemAt: vi.fn(), deleteTextAt: vi.fn() }));
vi.mock('../../src/view/group-write', () => ({ queueGroupAction: state.queueGroupAction }));
vi.mock('../../src/view/heading-field', () => ({ addHeading: vi.fn() }));
vi.mock('../../src/view/item-quick-menu', () => ({ itemQuickMenu: vi.fn() }));
vi.mock('../../src/view/menu-press', () => ({
	showViewMenu: (_view: unknown, _menu: unknown, show: () => void) => show(),
}));
vi.mock('../../src/view/section-menus', () => ({
	addSelectEntry: vi.fn(),
	editItemInMarkdown: vi.fn(),
	headingMenu: vi.fn(),
	listMenu: vi.fn(),
}));
vi.mock('../../src/view/select', () => ({ SELECTED_CLASS: 'princelists-selected', clearSelection: vi.fn() }));
vi.mock('../../src/view/selection-bar', () => ({ openMoveMenu: vi.fn(), openSelectionTags: vi.fn() }));
vi.mock('../../src/view/selection-date', () => ({ openSelectionDate: vi.fn() }));
vi.mock('../../src/view/text-editor', () => ({ openNewText: vi.fn(), TEXT_ICON: 'pilcrow' }));

const { toggleSelectionTick } = await import('../../src/view/selection-menu');
const { openRowMenuAt } = await import('../../src/view/menus');
const { syncRovingTabIndex } = await import('../../src/view/row-focus');

function makeView(text: string) {
	const containerEl = document.body.createDiv({ cls: 'princelists-view' });
	const contentEl = containerEl.createDiv({ cls: 'princelists-content' });
	const listScrollEl = contentEl.createDiv({ cls: 'princelists-scroll', attr: { tabindex: -1 } });
	const listSizerEl = listScrollEl.createDiv({ cls: 'princelists-sizer' });
	const editing = new ListEditing(() => 3);
	editing.text = text;
	const selection = new RowSelection(editing);

	const ul = listSizerEl.createEl('ul', { cls: 'princelists-items' });
	const item1 = ul.createEl('li', { cls: 'princelists-item', attr: { 'data-princelists-line': 3 } });
	const item2 = ul.createEl('li', { cls: 'princelists-item', attr: { 'data-princelists-line': 4 } });

	const view = {
		containerEl,
		contentEl,
		listScrollEl,
		listSizerEl,
		editing,
		selection,
		text,
		activeRow: null,
		parse: () => {
			const lines = splitLines(text);
			return { lines, model: parseList(lines, 3) };
		},
	} as unknown as PrinceListView;

	return { view, containerEl, item1, item2 };
}

describe('toggleSelectionTick', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		document.body.empty();
	});

	test('ticks all selected items when any is unticked, and unticks all when all are ticked', () => {
		const mixed = '---\nprincelists: true\n---\n- [ ] Milk\n- [x] Bread\n';
		const { view: mixedView } = makeView(mixed);
		mixedView.selection.selectAll([3, 4]);
		toggleSelectionTick(mixedView);
		expect(state.queueGroupAction).toHaveBeenCalledTimes(1);
		const planMixed = state.queueGroupAction.mock.calls[0]?.[2] as (t: string, s: number, r: number[]) => { next: string } | null;
		const tickedResult = planMixed(mixed, 3, [3, 4]);
		expect(tickedResult?.next).toContain('- [x] Milk');

		state.queueGroupAction.mockClear();
		const allTicked = '---\nprincelists: true\n---\n- [x] Milk\n- [x] Bread\n';
		const { view: tickedView } = makeView(allTicked);
		tickedView.selection.selectAll([3, 4]);
		toggleSelectionTick(tickedView);
		expect(state.queueGroupAction).toHaveBeenCalledTimes(1);
		const planUntick = state.queueGroupAction.mock.calls[0]?.[2] as (t: string, s: number, r: number[]) => { next: string } | null;
		const untickedResult = planUntick(allTicked, 3, [3, 4]);
		expect(untickedResult?.next).toContain('- [ ] Milk');
		expect(untickedResult?.next).toContain('- [ ] Bread');
	});

	test('does nothing when selection is empty', () => {
		const { view } = makeView('---\nprincelists: true\n---\n- [ ] Milk\n');
		toggleSelectionTick(view);
		expect(state.queueGroupAction).not.toHaveBeenCalled();
	});
});

describe('openRowMenuAt', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		state.hideCallbacks.length = 0;
	});

	afterEach(() => {
		document.body.empty();
	});

	test('opens menu at the row, marks it, and restores focus to the row when focus falls back to body', () => {
		const { view, item1 } = makeView('---\nprincelists: true\n---\n- [ ] Milk\n- [ ] Bread\n');
		syncRovingTabIndex(view);

		expect(openRowMenuAt(view, item1)).toBe(true);
		expect(state.showAtPosition).toHaveBeenCalledTimes(1);
		expect(item1.hasClass('princelists-menu-target')).toBe(true);

		document.body.focus();
		for (const cb of state.hideCallbacks) cb();
		expect(item1.hasClass('princelists-menu-target')).toBe(false);
		expect(document.activeElement).toBe(item1);
	});

	test('does not steal focus from a popover mounted on containerEl when menu hides', () => {
		const { view, containerEl, item1 } = makeView('---\nprincelists: true\n---\n- [ ] Milk\n- [ ] Bread\n');
		syncRovingTabIndex(view);

		expect(openRowMenuAt(view, item1)).toBe(true);
		const popoverInput = containerEl.createEl('input', { type: 'text' });
		popoverInput.focus();

		for (const cb of state.hideCallbacks) cb();
		expect(document.activeElement).toBe(popoverInput);
	});
});
