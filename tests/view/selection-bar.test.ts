// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';
import './obsidian-dom';

const state = vi.hoisted(() => ({
	refreshed: [] as unknown[],
	hasHeadings: false,
	hasOtherLists: false,
	moveToListCalls: [] as { rows: readonly number[]; clearSelection?: boolean }[],
	menuHides: [] as (() => void)[],
}));

vi.mock('obsidian', () => ({
	Menu: class {
		addSeparator() {
			return this;
		}
		addItem(cb: (item: unknown) => void) {
			const item = { setTitle: () => item, setIcon: () => item, onClick: () => item };
			cb(item);
			return this;
		}
		showAtPosition() {
			return this;
		}
		hide() {}
	},
	setIcon: () => undefined,
	setTooltip: () => undefined,
}));
vi.mock('../../src/obsidian/marker', () => ({ contentStartLine: () => 0 }));
vi.mock('../../src/obsidian/move-to-list', () => ({
	hasOtherLists: () => state.hasOtherLists,
	openMoveToList: (_view: unknown, rows: readonly number[], opts?: { clearSelection?: boolean }) => {
		state.moveToListCalls.push({ rows, clearSelection: opts?.clearSelection });
	},
}));
vi.mock('../../src/view/selection-date', () => ({ refreshSelectionDate: (view: unknown) => state.refreshed.push(view) }));
vi.mock('../../src/view/tags-popover', () => ({ closeTagsPopover: () => undefined, isInTagsPopover: () => false, syncTagsPopover: () => undefined }));
vi.mock('../../src/view/selection-menu', () => ({
	addGroupEntries: () => undefined,
	deleteSelection: () => undefined,
	listHasHeadings: () => state.hasHeadings,
	moveSelectionTo: () => undefined,
}));
vi.mock('../../src/view/selection-tag-popover', () => ({ openSelectionTagPopover: () => undefined }));
vi.mock('../../src/view/move-menu', () => ({ addMoveChoices: () => undefined }));
vi.mock('../../src/view/menu-press', () => ({ showViewMenu: (_v: unknown, _m: unknown, show: () => void) => show() }));
vi.mock('../../src/view/menu-anchor', () => ({ onMenuHide: (_m: unknown, fn: () => void) => state.menuHides.push(fn) }));
vi.mock('../../src/view/select', () => ({ clearSelection: () => undefined, focusList: () => undefined }));

const { buildSelectionBar, syncSelectionBar } = await import('../../src/view/selection-bar');

function makeView() {
	const containerEl = document.body.createDiv();
	const contentEl = document.body.createDiv();
	return {
		app: {},
		file: { path: 'List.md' },
		containerEl,
		contentEl,
		registerDomEvent: (el: HTMLElement, type: string, fn: EventListener) => el.addEventListener(type, fn),
		selecting: true,
		selection: { lines: () => [0] },
		text: '- [ ] a\n',
	};
}

// The redraw after every write syncs the bar, which is how an open "Set date" follows the list.
test('a sync refreshes an open Set date', () => {
	state.refreshed.length = 0;
	state.hasHeadings = false;
	state.hasOtherLists = false;
	const view = makeView();
	buildSelectionBar(view as never);

	syncSelectionBar(view as never);

	expect(state.refreshed).toEqual([view]);
});

test('Move to uses dialog popup semantics and opens Move to list directly when list has no headings', () => {
	state.hasHeadings = false;
	state.hasOtherLists = true;
	state.moveToListCalls.length = 0;
	const view = makeView();
	const barEl = buildSelectionBar(view as never);
	syncSelectionBar(view as never);

	const moveBtn = barEl.querySelector('.princelists-selection-move') as HTMLButtonElement;
	expect(moveBtn.disabled).toBe(false);
	expect(moveBtn.getAttribute('aria-haspopup')).toBe('dialog');
	expect(moveBtn.hasAttribute('aria-expanded')).toBe(false);

	moveBtn.click();
	expect(state.moveToListCalls).toEqual([{ rows: [0], clearSelection: true }]);
});

test('Move to uses menu popup semantics and toggles aria-expanded when list has headings', () => {
	state.hasHeadings = true;
	state.hasOtherLists = true;
	state.menuHides.length = 0;
	const view = makeView();
	const barEl = buildSelectionBar(view as never);
	syncSelectionBar(view as never);

	const moveBtn = barEl.querySelector('.princelists-selection-move') as HTMLButtonElement;
	expect(moveBtn.disabled).toBe(false);
	expect(moveBtn.getAttribute('aria-haspopup')).toBe('menu');
	expect(moveBtn.getAttribute('aria-expanded')).toBe('false');

	moveBtn.click();
	expect(moveBtn.getAttribute('aria-expanded')).toBe('true');

	state.menuHides.forEach((fn) => fn());
	expect(moveBtn.getAttribute('aria-expanded')).toBe('false');
});
