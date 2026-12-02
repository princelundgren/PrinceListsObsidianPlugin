// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';

const { openTextEditor, closeTextEditor, handleLinkClick, openCard, showTextMenu, showContextMenu } = vi.hoisted(() => ({
	openTextEditor: vi.fn(),
	closeTextEditor: vi.fn(),
	handleLinkClick: vi.fn(),
	openCard: vi.fn(),
	showTextMenu: vi.fn(),
	showContextMenu: vi.fn(),
}));

// The classes other modules in the graph extend when they load; the clicks here never reach them.
vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false },
	AbstractInputSuggest: class {},
	Component: class {},
	FuzzySuggestModal: class {},
	ItemView: class {},
	MarkdownRenderChild: class {},
	Modal: class {},
}));
vi.mock('../../src/view/text-editor', async (importOriginal) => ({ ...(await importOriginal<object>()), openTextEditor, closeTextEditor }));
vi.mock('../../src/view/notes', async (importOriginal) => ({ ...(await importOriginal<object>()), handleLinkClick, handleLinkMenu: () => false }));
vi.mock('../../src/view/card', async (importOriginal) => ({ ...(await importOriginal<object>()), openCard }));
vi.mock('../../src/view/text-menu', async (importOriginal) => ({ ...(await importOriginal<object>()), showTextMenu }));
vi.mock('../../src/view/menus', async (importOriginal) => ({ ...(await importOriginal<object>()), showContextMenu }));
vi.mock('../../src/view/picture-menu', async (importOriginal) => ({ ...(await importOriginal<object>()), showPictureMenu: () => false }));
vi.mock('../../src/view/pictures', async (importOriginal) => ({ ...(await importOriginal<object>()), registerPictureEvents: () => {} }));
vi.mock('../../src/view/select', async (importOriginal) => ({ ...(await importOriginal<object>()), keepTextUnselected: () => {}, onSelectClick: () => false }));
vi.mock('../../src/view/tag-strip', async (importOriginal) => ({ ...(await importOriginal<object>()), stripClick: () => false }));

const { registerFieldEvents } = await import('../../src/view/events');

beforeEach(() => {
	vi.clearAllMocks();
	handleLinkClick.mockReturnValue(false);
	showTextMenu.mockReturnValue(false);
	document.body.replaceChildren();
});

// A drawn text on line 2 with a link in it, and an item on line 4, in a view with no card or text editor open.
function setUp() {
	const contentEl = document.body.appendChild(document.createElement('div'));
	const row = (cls: string, line: number) => {
		const el = contentEl.appendChild(document.createElement('div'));
		el.classList.add(cls);
		el.setAttribute('data-princelists-line', String(line));
		return el;
	};
	const text = row('princelists-text', 2);
	const link = text.appendChild(document.createElement('a'));
	const item = row('princelists-item', 4);
	const view = {
		contentEl,
		card: null,
		textEditor: null as { el: HTMLElement } | null,
		swallowNextClick: false,
		registerDomEvent: (el: HTMLElement, type: string, listener: EventListener, options?: AddEventListenerOptions) => el.addEventListener(type, listener, options),
	};
	registerFieldEvents(view as unknown as PrinceListView);
	return { view, text, link, item };
}

const click = (el: HTMLElement) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));

test('a click on a text opens its editor', () => {
	const { view, text } = setUp();
	click(text);
	expect(openTextEditor).toHaveBeenCalledWith(view, text);
});

test('a click on a link in a text follows the link instead', () => {
	const { link } = setUp();
	handleLinkClick.mockReturnValue(true);
	click(link);
	expect(openTextEditor).not.toHaveBeenCalled();
});

test('a click outside an open text\'s editor closes it, and opens no card', () => {
	const { view, item } = setUp();
	view.textEditor = { el: view.contentEl.appendChild(document.createElement('div')) };
	click(item);
	expect(closeTextEditor).toHaveBeenCalledWith(view, null);
	expect(openCard).not.toHaveBeenCalled();
});

test('a click in an open text\'s editor leaves it open', () => {
	const { view } = setUp();
	const editorEl = view.contentEl.appendChild(document.createElement('div'));
	view.textEditor = { el: editorEl };
	click(editorEl.appendChild(document.createElement('span')));
	expect(closeTextEditor).not.toHaveBeenCalled();
	expect(openTextEditor).not.toHaveBeenCalled();
});

test('a right-click on a text shows its menu, not the row menu', () => {
	const { text } = setUp();
	showTextMenu.mockReturnValue(true);
	text.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
	expect(showTextMenu).toHaveBeenCalled();
	expect(showContextMenu).not.toHaveBeenCalled();
});
