// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import type { PrinceListView } from '../../src/view/list-view';

// The notes editor is stood in for: what's tested is what opening and closing a new text write.
// `closing` stands in for a close that writes, such as an emptied text's editor deleting its text.
const { typed, closing } = vi.hoisted(() => ({ typed: [] as unknown[], closing: { run: () => {} } }));
vi.mock('obsidian', () => ({ Notice: class {}, Platform: { isMobile: false, isPhone: false } }));
vi.mock('../../src/view/card', () => ({ closeCard: () => closing.run() }));
vi.mock('../../src/view/list-follow', () => ({ handleTyped: (_view: unknown, edit: unknown) => typed.push(edit) }));
vi.mock('../../src/view/fields', () => ({ closeListNote: () => {}, visitListNote: () => null, warnListNote: () => {} }));
vi.mock('../../src/view/render-list', () => ({ lineOf: () => null }));
vi.mock('../../src/view/notes-editor', () => ({
	showNotesEditor: () => ({ focus: vi.fn(), dispatch: vi.fn(), destroy: vi.fn(), state: { doc: { length: 0 } } }),
}));

const { openNewText, closeTextEditor, placeTextEditor } = await import('../../src/view/text-editor');

const LIST = '---\nprincelists: true\n---\n# H\n- [ ] a\n\nSep\n\n- [ ] b\n';

function setUp() {
	const contentStart = (text: string) => (text.startsWith('---\n') ? text.split('\n').indexOf('---', 1) + 1 : 0);
	const editing = new ListEditing(contentStart);
	editing.text = LIST;
	const render = vi.fn();
	const expand = vi.fn();
	const view = {
		editing,
		render,
		textEditor: null,
		collapsed: { expand },
		parse: () => {
			const lines = splitLines(editing.text);
			return { lines, model: parseList(lines, contentStart(editing.text)) };
		},
	} as unknown as PrinceListView;
	return { view, render, expand };
}

beforeEach(() => {
	typed.length = 0;
	closing.run = () => {};
});

test('New text below opens an editor at the line after the item, with nothing written', () => {
	const { view, render } = setUp();
	openNewText(view, { afterItem: 4 });
	expect(view.textEditor?.at.line).toBeNull();
	expect(render).toHaveBeenCalled();
	expect(placeTextEditor(view, null)?.line).toBe(5);
	expect(view.editing.text).toBe(LIST);
});

test('closing a new text with nothing typed writes nothing and closes its editor', () => {
	const { view } = setUp();
	openNewText(view, { afterItem: 4 });
	closeTextEditor(view, null);
	expect(typed).toEqual([]);
	expect(view.editing.text).toBe(LIST);
	expect(view.textEditor).toBeNull();
});

test('a place that holds no such row opens nothing', () => {
	const { view } = setUp();
	openNewText(view, { afterText: 4 });
	expect(view.textEditor).toBeNull();
});

test('a new text whose place goes ends with its editor, so the place coming back brings no text', () => {
	const { view } = setUp();
	openNewText(view, { afterItem: 4 });
	view.editing.outsideChange(LIST.replace('- [ ] a\n', '```\n- [ ] a\n'));
	expect(placeTextEditor(view, null)).toBeNull();
	view.editing.outsideChange(LIST);
	expect(view.editing.newTextLine()).toBeNull();
});

test('New text under a collapsed heading opens its section, as New item does', () => {
	const { view, expand } = setUp();
	openNewText(view, { underHeading: 3 });
	expect(expand).toHaveBeenCalledWith(3);
});

test("New text after a row opens the row's section, as the list's menu can add one in a collapsed section", () => {
	const { view, expand } = setUp();
	openNewText(view, { afterItem: 8 });
	expect(expand).toHaveBeenCalledWith(3);
});

test('New text below follows its item when closing what was open moves it', () => {
	const { view } = setUp();
	// The text Sep and its empty line above go as the open editor closes: b moves from line 8 to 6.
	closing.run = () => view.editing.outsideChange(LIST.replace('\nSep\n', ''));
	openNewText(view, { afterItem: 8 });
	expect(placeTextEditor(view, null)?.line).toBe(7);
});
