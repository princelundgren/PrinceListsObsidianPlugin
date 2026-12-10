// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';
import './obsidian-dom';

const { refreshed } = vi.hoisted(() => ({ refreshed: [] as unknown[] }));

vi.mock('obsidian', () => ({ Menu: class {}, setIcon: () => undefined, setTooltip: () => undefined }));
vi.mock('../../src/obsidian/marker', () => ({ contentStartLine: () => 0 }));
vi.mock('../../src/obsidian/move-to-list', () => ({ hasOtherLists: () => false, openMoveToList: () => undefined }));
vi.mock('../../src/view/selection-date', () => ({ refreshSelectionDate: (view: unknown) => refreshed.push(view) }));
vi.mock('../../src/view/tags-popover', () => ({ closeTagsPopover: () => undefined, isInTagsPopover: () => false, syncTagsPopover: () => undefined }));
vi.mock('../../src/view/selection-menu', () => ({ addGroupEntries: () => undefined, deleteSelection: () => undefined, listHasHeadings: () => false, moveSelectionTo: () => undefined }));
vi.mock('../../src/view/selection-tag-popover', () => ({ openSelectionTagPopover: () => undefined }));
vi.mock('../../src/view/move-menu', () => ({ addMoveChoices: () => undefined }));
vi.mock('../../src/view/menu-press', () => ({ showViewMenu: () => undefined }));
vi.mock('../../src/view/menu-anchor', () => ({ onMenuHide: () => undefined }));
vi.mock('../../src/view/select', () => ({ clearSelection: () => undefined, focusList: () => undefined }));

const { buildSelectionBar, syncSelectionBar } = await import('../../src/view/selection-bar');

// The redraw after every write syncs the bar, which is how an open "Set date" follows the list.
test('a sync refreshes an open Set date', () => {
	const view = {
		containerEl: document.body.createDiv(),
		contentEl: document.body.createDiv(),
		registerDomEvent: () => undefined,
		selecting: true,
		selection: { lines: () => [0] },
		text: '- [ ] a\n',
	};
	buildSelectionBar(view as never);

	syncSelectionBar(view as never);

	expect(refreshed).toEqual([view]);
});
