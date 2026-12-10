// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import { RowSelection } from '../../src/core/selection';
import type { PrinceListView } from '../../src/view/list-view';

const calls = vi.hoisted(() => ({
	copyItems: vi.fn(),
	copySection: vi.fn(),
	copyTextBlock: vi.fn(),
	cutItems: vi.fn(),
	cutSection: vi.fn(),
	cutTextBlock: vi.fn(),
	pasteAt: vi.fn(),
	focusRowOrFallback: vi.fn(),
}));

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false, isPhone: false },
	getFrontMatterInfo: (text: string) => {
		const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
		if (!m) return { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
		return { exists: true, frontmatter: m[1] ?? '', from: 4, to: 4 + (m[1]?.length ?? 0), contentStart: m[0].length };
	},
	parseYaml: (yaml: string) => (yaml.includes('princelists: true') ? { princelists: true } : {}),
	AbstractInputSuggest: class {},
	Modal: class {},
	FuzzySuggestModal: class {},
	Menu: class {},
	Notice: class {},
	setIcon: () => {},
}));

vi.mock('../../src/view/clipboard-actions', () => ({
	copyItems: calls.copyItems,
	copyTextBlock: calls.copyTextBlock,
	cutItems: calls.cutItems,
	cutTextBlock: calls.cutTextBlock,
	pasteAt: calls.pasteAt,
}));

vi.mock('../../src/view/section-clip-actions', () => ({
	copySection: calls.copySection,
	cutSection: calls.cutSection,
}));

vi.mock('../../src/view/row-focus', () => ({
	NAV_ROW_SELECTOR: '.princelists-item, .princelists-heading, .princelists-text',
	fallbackIndexForLine: () => 1,
	focusRowOrFallback: calls.focusRowOrFallback,
}));

const { copyFromKeyboard, cutFromKeyboard, pasteFromKeyboard } = await import('../../src/view/clipboard-keys');

const FRONT = '---\nprincelists: true\n---\n';

function makeListView(collapsedSelection = true) {
	const editing = new ListEditing(() => 3);
	editing.text = `${FRONT}## Work\n- [ ] Task\n`;
	const selection = new RowSelection(editing);
	const contentEl = document.body.createDiv();
	Object.defineProperty(contentEl, 'win', {
		value: { getSelection: () => ({ isCollapsed: collapsedSelection }) },
	});
	const headerBtn = contentEl.createEl('button');
	const listScrollEl = contentEl.createDiv({ cls: 'princelists-scroll' });
	const headingEl = listScrollEl.createDiv({ cls: 'princelists-heading', attr: { 'data-princelists-line': '3' } });
	const itemEl = listScrollEl.createDiv({ cls: 'princelists-item', attr: { 'data-princelists-line': '4' } });
	const view = {
		text: editing.text,
		editing,
		selection,
		contentEl,
		listScrollEl,
		selectionRowsEl: listScrollEl,
		shownMenu: null,
		addMenu: null,
		card: null,
		textEditor: null,
		headingField: null,
	} as unknown as PrinceListView;
	return { view, headerBtn, listScrollEl, headingEl, itemEl };
}

function keyEvent(target: HTMLElement): KeyboardEvent {
	const evt = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true });
	Object.defineProperty(evt, 'target', { value: target });
	return evt;
}

beforeEach(() => {
	calls.copyItems.mockReset();
	calls.copyTextBlock.mockReset();
	calls.cutItems.mockReset();
	calls.cutTextBlock.mockReset();
	calls.pasteAt.mockReset();
	calls.focusRowOrFallback.mockReset();
});

describe('clipboard-keys', () => {
	test('Mod+C passes through when DOM text selection is non-collapsed', () => {
		const { view, itemEl } = makeListView(false);
		expect(copyFromKeyboard(view, keyEvent(itemEl))).toBe(true);
		expect(calls.copyItems).not.toHaveBeenCalled();
	});

	test('Mod+C and Mod+X act on focused item row and pass through inside an open card', () => {
		const { view, itemEl } = makeListView(true);
		expect(copyFromKeyboard(view, keyEvent(itemEl))).toBe(false);
		expect(calls.copyItems).toHaveBeenCalledWith(view, [4]);

		expect(cutFromKeyboard(view, keyEvent(itemEl))).toBe(false);
		expect(calls.cutItems).toHaveBeenCalledWith(view, [4], expect.any(Object));
		const onCut = (calls.cutItems.mock.calls[0]?.[2] as { onCut?: () => void } | undefined)?.onCut;
		expect(typeof onCut).toBe('function');
		onCut?.();
		expect(calls.focusRowOrFallback).toHaveBeenCalledWith(view, null, 1, true);

		const cardEl = view.listScrollEl.createDiv();
		const cardBtn = cardEl.createEl('button');
		(view as { card: { el: HTMLElement } }).card = { el: cardEl };
		expect(copyFromKeyboard(view, keyEvent(cardBtn))).toBe(true);
		expect(pasteFromKeyboard(view, keyEvent(cardBtn))).toBe(true);
	});

	test('Mod+V pastes below focused item, first under heading, at first on scroll container, and ignores header buttons', () => {
		const { view, headerBtn, listScrollEl, headingEl, itemEl } = makeListView(true);

		expect(pasteFromKeyboard(view, keyEvent(headerBtn))).toBe(true);
		expect(calls.pasteAt).not.toHaveBeenCalled();

		expect(pasteFromKeyboard(view, keyEvent(itemEl))).toBe(false);
		expect(calls.pasteAt).toHaveBeenLastCalledWith(view, { after: 4 }, expect.any(Object));

		expect(pasteFromKeyboard(view, keyEvent(headingEl))).toBe(false);
		expect(calls.pasteAt).toHaveBeenLastCalledWith(view, { firstUnder: 3 }, expect.any(Object));

		expect(pasteFromKeyboard(view, keyEvent(listScrollEl))).toBe(false);
		expect(calls.pasteAt).toHaveBeenLastCalledWith(view, 'first', expect.any(Object));
	});

	test('Mod+C, Mod+X, and Mod+V act on focused text blocks', () => {
		const { view, listScrollEl } = makeListView(true);
		const textEl = listScrollEl.createDiv({ cls: 'princelists-text', attr: { 'data-princelists-line': '5' } });
		expect(copyFromKeyboard(view, keyEvent(textEl))).toBe(false);
		expect(calls.copyTextBlock).toHaveBeenCalledWith(view, 5);

		expect(cutFromKeyboard(view, keyEvent(textEl))).toBe(false);
		expect(calls.cutTextBlock).toHaveBeenCalledWith(view, 5, expect.any(Object));
		const onCut = (calls.cutTextBlock.mock.calls[0]?.[2] as { onCut?: () => void } | undefined)?.onCut;
		expect(typeof onCut).toBe('function');
		onCut?.();
		expect(calls.focusRowOrFallback).toHaveBeenCalledWith(view, null, 1, true);

		expect(pasteFromKeyboard(view, keyEvent(textEl))).toBe(false);
		expect(calls.pasteAt).toHaveBeenLastCalledWith(view, { afterText: 5 }, expect.any(Object));
	});

	test('Mod+C and Mod+X copy and cut a focused heading section', () => {
		const { view, headingEl } = makeListView(true);
		expect(copyFromKeyboard(view, keyEvent(headingEl))).toBe(false);
		expect(calls.copySection).toHaveBeenCalledWith(view, 3);

		expect(cutFromKeyboard(view, keyEvent(headingEl))).toBe(false);
		expect(calls.cutSection).toHaveBeenCalledWith(view, 3, expect.any(Object));
		const onCut = (calls.cutSection.mock.calls[0]?.[2] as { onCut?: () => void } | undefined)?.onCut;
		expect(typeof onCut).toBe('function');
		onCut?.();
		expect(calls.focusRowOrFallback).toHaveBeenCalledWith(view, null, 1, true);
	});

	test('Mod+C/X act on item-only selections, skip selections with a heading, and Mod+V pastes below selection', () => {
		const { view, itemEl } = makeListView(true);
		view.selection.toggle(4);
		expect(copyFromKeyboard(view, keyEvent(itemEl))).toBe(false);
		expect(calls.copyItems).toHaveBeenCalledWith(view, [4]);
		expect(cutFromKeyboard(view, keyEvent(itemEl))).toBe(false);
		expect(calls.cutItems).toHaveBeenCalledWith(view, [4], expect.any(Object));
		const cutOpts = calls.cutItems.mock.calls[0]?.[2] as { clearSelection?: boolean } | undefined;
		expect(cutOpts?.clearSelection).toBe(true);

		view.selection.toggle(3); // heading line
		expect(copyFromKeyboard(view, keyEvent(itemEl))).toBe(true);
		expect(cutFromKeyboard(view, keyEvent(itemEl))).toBe(true);
		expect(pasteFromKeyboard(view, keyEvent(itemEl))).toBe(false);
		const pasteOpts = calls.pasteAt.mock.calls[calls.pasteAt.mock.calls.length - 1]?.[2] as { clearSelection?: boolean } | undefined;
		expect(pasteOpts?.clearSelection).toBe(true);
	});
});
