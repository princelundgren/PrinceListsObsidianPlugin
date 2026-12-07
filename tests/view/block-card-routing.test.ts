// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import type { ListBlock } from '../../src/view/list-block';

const {
	openBlockCard,
	closeBlockCard,
	addBlockCardItem,
	handleBlockCardClick,
	handleBlockCardContextMenu,
	showBlockAddMenu,
	showBlockRowMenu,
	showBlockHeadingMenu,
	showBlockTextMenu,
	openTextEditor,
	closeTextEditor,
	openBlockField,
	addBlockItem,
	showBlockItemMenu,
	openBlockItemInList,
	queueCardTick,
	handleLinkClick,
	clearSelection,
} = vi.hoisted(() => ({
	openBlockCard: vi.fn(),
	closeBlockCard: vi.fn(),
	addBlockCardItem: vi.fn(),
	handleBlockCardClick: vi.fn(() => false),
	handleBlockCardContextMenu: vi.fn(() => false),
	showBlockAddMenu: vi.fn(),
	showBlockRowMenu: vi.fn(),
	showBlockHeadingMenu: vi.fn(),
	showBlockTextMenu: vi.fn(),
	openTextEditor: vi.fn(),
	closeTextEditor: vi.fn(),
	openBlockField: vi.fn(),
	addBlockItem: vi.fn(),
	showBlockItemMenu: vi.fn(),
	openBlockItemInList: vi.fn(),
	queueCardTick: vi.fn(),
	handleLinkClick: vi.fn(() => false),
	clearSelection: vi.fn(() => false),
}));

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false },
	Keymap: { isModifier: () => false },
	getLanguage: () => 'en',
	Notice: class {},
	Menu: class {},
	AbstractInputSuggest: class {},
	Component: class {},
	FuzzySuggestModal: class {},
	ItemView: class {},
	MarkdownRenderChild: class {},
	Modal: class {},
}));
vi.mock('../../src/view/block-card', () => ({
	openBlockCard,
	closeBlockCard,
	addBlockCardItem,
	handleBlockCardClick,
	blockRowElement: (_block: ListBlock, target: Element) => {
		const rowEl = target.closest<HTMLElement>('.princelists-item');
		if (!rowEl) return null;
		const line = Number(rowEl.getAttribute('data-princelists-line'));
		return Number.isNaN(line) ? null : { rowEl, line };
	},
}));
vi.mock('../../src/view/block-menu', () => ({
	handleBlockCardContextMenu,
	showBlockAddMenu,
	showBlockRowMenu,
	showBlockHeadingMenu,
	showBlockTextMenu,
	openBlockItemInList,
}));
vi.mock('../../src/view/text-editor', () => ({
	TEXT_ICON: 'pilcrow',
	openTextEditor,
	closeTextEditor,
}));
vi.mock('../../src/view/block-fields', () => ({
	BLOCK_FIELD_CLASS: 'princelists-block-field',
	BLOCK_OPEN_CLASS: 'princelists-block-open',
	BLOCK_TRASH_CLASS: 'princelists-block-trash',
	openBlockField,
	closeBlockField: vi.fn(),
	addBlockItem,
	addBlockItemBelow: vi.fn(),
	deleteBlockItem: vi.fn(),
	showBlockItemMenu,
}));
vi.mock('../../src/view/notes', () => ({
	handleLinkClick,
	handleLinkMenu: () => false,
	NOTES_CHECKBOX_SELECTOR: '.princelists-card-notes input[type="checkbox"]',
}));
vi.mock('../../src/view/select', () => ({
	clearSelection,
	onSelectClick: () => false,
}));
vi.mock('../../src/view/tick', () => ({
	queueTick: queueCardTick,
}));

const { NEW_ITEM_CLASS, registerBlockEvents } = await import('../../src/view/block-events');

beforeEach(() => {
	vi.clearAllMocks();
	handleBlockCardClick.mockReturnValue(false);
	handleBlockCardContextMenu.mockReturnValue(false);
	handleLinkClick.mockReturnValue(false);
	document.body.replaceChildren();
});

function setUp(compact: boolean) {
	const rootEl = document.body.appendChild(document.createElement('div'));
	const headingEl = rootEl.appendChild(document.createElement('h2'));
	headingEl.classList.add('princelists-heading');
	headingEl.setAttribute('data-princelists-line', '2');
	const collapseBtn = headingEl.appendChild(document.createElement('button'));
	collapseBtn.classList.add('princelists-collapse');
	const rowEl = rootEl.appendChild(document.createElement('li'));
	rowEl.classList.add('princelists-item');
	rowEl.setAttribute('data-princelists-line', '3');
	const textEl = rootEl.appendChild(document.createElement('div'));
	textEl.classList.add('princelists-text');
	textEl.setAttribute('data-princelists-line', '4');
	const newBtn = rootEl.appendChild(document.createElement('button'));
	newBtn.classList.add(NEW_ITEM_CLASS);
	const toggle = vi.fn();
	const render = vi.fn();
	const block = {
		app: {},
		file: { path: 'Groceries.md' },
		containerEl: rootEl,
		contentEl: rootEl,
		selectionRowsEl: rootEl,
		selectionFocusEl: rootEl,
		compact,
		card: null,
		field: null,
		headingField: null,
		textEditor: null,
		collapsed: { toggle },
		selection: { clear: vi.fn(), setAnchor: vi.fn(), lines: () => [], keepOnly: vi.fn(), size: 0 },
		selecting: false,
		onSelectionChange: vi.fn(),
		render,
		swallowNextClick: false,
		rowsMatchText: () => true,
		registerDomEvent: (el: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions) =>
			el.addEventListener(type, listener, options),
	} as unknown as ListBlock;
	registerBlockEvents(block, rootEl, 'Note.md');
	return { block, rootEl, headingEl, collapseBtn, rowEl, textEl, newBtn, toggle, render };
}

test('top-level block opens a full card on row click, New item, and full menu on right-click', () => {
	const { block, rowEl, newBtn } = setUp(false);

	rowEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(openBlockCard).toHaveBeenCalledWith(block, 3, true);
	expect(openBlockField).not.toHaveBeenCalled();

	newBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(addBlockCardItem).toHaveBeenCalledWith(block, 'first');

	newBtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
	expect(showBlockAddMenu).toHaveBeenCalledWith(block, expect.any(MouseEvent));

	rowEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
	expect(showBlockRowMenu).toHaveBeenCalledWith(block, expect.any(MouseEvent), rowEl, 3);
});

test('top-level block collapses/expands headings, opens text editor, and opens menus on right-click', () => {
	const { block, headingEl, collapseBtn, textEl, toggle, render } = setUp(false);

	collapseBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(toggle).toHaveBeenCalledWith(2);
	expect(render).toHaveBeenCalledTimes(1);

	headingEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
	expect(showBlockHeadingMenu).toHaveBeenCalledWith(block, expect.any(MouseEvent), headingEl);

	textEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(openTextEditor).toHaveBeenCalledWith(block, textEl);

	textEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
	expect(showBlockTextMenu).toHaveBeenCalledWith(block, expect.any(MouseEvent), textEl);
});

test('while a card is open, clicking another row or its tick zone only closes the card, while its checkbox ticks', () => {
	const { block, rowEl } = setUp(false);
	const tickZone = rowEl.appendChild(document.createElement('span'));
	tickZone.classList.add('princelists-tick-zone');
	const checkbox = rowEl.appendChild(document.createElement('input'));
	checkbox.type = 'checkbox';
	checkbox.classList.add('princelists-checkbox');
	block.card = { el: document.createElement('li'), editor: null, inserted: null, lostAt: null };

	rowEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(closeBlockCard).toHaveBeenCalledTimes(1);
	expect(openBlockCard).not.toHaveBeenCalled();

	tickZone.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(closeBlockCard).toHaveBeenCalledTimes(2);
	expect(queueCardTick).not.toHaveBeenCalled();

	checkbox.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(queueCardTick).toHaveBeenCalledWith(block, rowEl);
	expect(closeBlockCard).toHaveBeenCalledTimes(2);
});

test('nested compact block keeps inline title field and compact menu', () => {
	const { block, rowEl, newBtn } = setUp(true);

	rowEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(openBlockField).toHaveBeenCalledWith(block, 3, null);
	expect(openBlockCard).not.toHaveBeenCalled();

	newBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
	expect(addBlockItem).toHaveBeenCalledWith(block, 'first');

	rowEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
	expect(showBlockItemMenu).toHaveBeenCalledWith(block, expect.any(MouseEvent), 3);
});

test('stops propagation on handled link clicks, clears selection on +/text clicks, and flags empty compact Open in list', () => {
	const top = setUp(false);
	const parentClick = vi.fn();
	document.body.addEventListener('click', parentClick);
	try {
		handleLinkClick.mockReturnValueOnce(true);
		top.rowEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(parentClick).not.toHaveBeenCalled();

		top.newBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(clearSelection).toHaveBeenCalledWith(top.block);

		clearSelection.mockClear();
		top.textEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(clearSelection).toHaveBeenCalledWith(top.block);

		const compact = setUp(true);
		handleLinkClick.mockReturnValueOnce(true);
		compact.rowEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(parentClick).not.toHaveBeenCalled();

		const input = document.createElement('input');
		input.value = '   ';
		(compact.block as unknown as { field: unknown }).field = {
			line: { line: 3 },
			el: input,
			inserted: { before: '', expected: '', edit: { from: 0, to: 0, lines: [] } },
		};
		const openBtn = compact.rootEl.appendChild(document.createElement('button'));
		openBtn.classList.add('princelists-block-open');
		openBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(openBlockItemInList).toHaveBeenCalledWith(compact.block, 3, true);
	} finally {
		document.body.removeEventListener('click', parentClick);
	}
});
