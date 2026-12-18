// @vitest-environment jsdom
import './obsidian-dom';
import { history } from '@codemirror/commands';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { CardHost } from '../../src/view/card-host';

const platformState = { isDesktop: true, isMobile: false, isPhone: false };

vi.mock('obsidian', () => ({
	Platform: platformState,
	Keymap: { isModifier: () => false },
	Notice: class {},
	Modal: class {},
	ItemView: class {},
	MarkdownRenderChild: class {},
	AbstractInputSuggest: class {},
	FuzzySuggestModal: class {},
	Menu: class {},
	Component: class {
		private cleanups: (() => void)[] = [];
		register(fn: () => void): void {
			this.cleanups.push(fn);
		}
		registerDomEvent(el: EventTarget, type: string, cb: EventListener): void {
			el.addEventListener(type, cb);
			this.cleanups.push(() => el.removeEventListener(type, cb));
		}
		unload(): void {
			for (const fn of this.cleanups) fn();
			this.cleanups = [];
		}
	},
	MarkdownRenderer: {
		render: (_app: unknown, md: string, el: HTMLElement) => {
			el.textContent = md;
			return Promise.resolve();
		},
	},
	htmlToMarkdown: (html: string) => html,
	setIcon: () => {},
}));

const { drawnBlocksField } = await import('../../src/view/notes-blocks');
const {
	activeTableCellText,
	canEditActiveTableAsMarkdown,
	editActiveTableAsMarkdown,
	hasNotesFocus,
	NOTES_HAS_OPEN_TABLE_CLASS,
	NOTES_TABLE_CELL_CLASS,
	NOTES_TABLE_CELL_OPEN_CLASS,
	NOTES_TABLE_CLASS,
	NOTES_TABLE_SCROLL_CLASS,
	registerNotesVisitClose,
	TableWidget,
} = await import('../../src/view/notes-table');
const { applyNotesFormat } = await import('../../src/view/notes-keys');

const openEditors: EditorView[] = [];

function makeEditor(
	doc: string,
	readOnly = false,
): { editor: EditorView; hostEl: HTMLElement; setReadOnly: (locked: boolean) => void } {
	const hostEl = document.createElement('div');
	document.body.appendChild(hostEl);
	const children = new Set<{ unload?: () => void }>();
	const readOnlyCompartment = new Compartment();
	const view = {
		app: {},
		sourcePath: 'List.md',
		contentEl: hostEl,
		card: null,
		textEditor: null,
		shownMenu: null,
		addChild<T extends { unload?: () => void }>(c: T): T {
			children.add(c);
			return c;
		},
		removeChild(c: { unload?: () => void }): void {
			c.unload?.();
			children.delete(c);
		},
	} as unknown as CardHost;
	const editor = new EditorView({
		parent: hostEl,
		state: EditorState.create({
			doc,
			extensions: [history(), readOnlyCompartment.of(EditorState.readOnly.of(readOnly)), drawnBlocksField(view, 'List.md')],
		}),
	});
	openEditors.push(editor);
	return {
		editor,
		hostEl,
		setReadOnly: (locked: boolean) => {
			editor.dispatch({ effects: readOnlyCompartment.reconfigure(EditorState.readOnly.of(locked)) });
		},
	};
}

afterEach(() => {
	vi.restoreAllMocks();
	platformState.isPhone = false;
	for (const ed of openEditors.splice(0)) {
		ed.destroy();
		ed.dom.parentElement?.remove();
	}
});

describe('TableWidget and inline cell editor', () => {
	test('renders semantic table with alignments and edits a cell in place', () => {
		const { editor, hostEl } = makeEditor('| Item | Qty |\n| :--- | ---: |\n| Milk | 2 |');
		const headers = hostEl.querySelectorAll('thead th[scope="col"]');
		expect(headers).toHaveLength(2);
		expect(headers[0]?.getAttribute('data-align')).toBe('left');
		expect(headers[1]?.getAttribute('data-align')).toBe('right');

		const milkCell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		milkCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		expect(milkCell.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);
		expect(hasNotesFocus(editor)).toBe(true);

		const cellText = activeTableCellText(editor);
		expect(cellText).not.toBeNull();
		cellText!.replaceSelection(' (oat)');
		expect(editor.state.doc.toString()).toBe('| Item | Qty |\n| :--- | ---: |\n| Milk (oat) | 2 |');
	});

	test('desktop Enter moves down, adds row on last non-empty row, and removes empty last row at end of notes', () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const headerCell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="0"]`)!;
		headerCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));

		const fireEnter = () => {
			const cmContent = hostEl.querySelector<HTMLElement>('.princelists-table-cell-editor .cm-content')!;
			cmContent.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		};

		fireEnter();
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)?.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);

		// Advance past the 50ms Enter deduplication window.
		const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 200);
		fireEnter();
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |\n|  |  |');

		nowSpy.mockReturnValue(Date.now() + 400);
		fireEnter();
		// Empty last row removed, leaving trailing newline so caret exits cleanly outside table span.
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |\n');
		nowSpy.mockRestore();
	});

	test('phone Enter always inserts a row below and Shift+Enter inserts <br>', () => {
		platformState.isPhone = true;
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const headerCell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="0"]`)!;
		headerCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));

		const cmContent = hostEl.querySelector<HTMLElement>('.princelists-table-cell-editor .cm-content')!;
		cmContent.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
		expect(editor.state.doc.toString()).toBe('| A<br> | B |\n| --- | --- |\n| 1 | 2 |');

		const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 200);
		cmContent.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		expect(editor.state.doc.toString()).toBe('| A<br> | B |\n| --- | --- |\n|  |  |\n| 1 | 2 |');
		nowSpy.mockRestore();
	});

	test('Escape closes the cell and stops propagation, and Edit table in Markdown switches to raw Markdown', () => {
		const { hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		hostEl.tabIndex = -1;
		const cell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		expect(canEditActiveTableAsMarkdown(document)).toBe(true);

		let bubbled = false;
		hostEl.addEventListener('keydown', () => {
			bubbled = true;
		});
		const cmContent = hostEl.querySelector<HTMLElement>('.princelists-table-cell-editor .cm-content')!;
		cmContent.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(bubbled).toBe(false);
		expect(cell.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(false);

		expect(editActiveTableAsMarkdown(document)).toBe(true);
	});

	test('applyNotesFormat table inserts a 2x2 table and opens cell (0, 0)', async () => {
		const { editor, hostEl } = makeEditor('');
		applyNotesFormat(editor, 'table');
		expect(editor.state.doc.toString()).toBe('|  |  |\n| --- | --- |\n|  |  |');
		await Promise.resolve();
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="0"]`)?.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);
	});

	test('applyNotesFormat table on a blank line directly after prose opens cell (0, 0)', async () => {
		const { editor, hostEl } = makeEditor('before\n');
		editor.dispatch({ selection: { anchor: 'before\n'.length } });
		applyNotesFormat(editor, 'table');
		expect(editor.state.doc.toString()).toBe('before\n\n|  |  |\n| --- | --- |\n|  |  |');
		await Promise.resolve();
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="0"]`)?.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);
		expect(activeTableCellText(editor)).not.toBeNull();
		activeTableCellText(editor)!.replaceSelection('Header');
		expect(editor.state.doc.toString()).toBe('before\n\n| Header |  |\n| --- | --- |\n|  |  |');

		const between = makeEditor('before\n\nafter');
		between.editor.dispatch({ selection: { anchor: 'before\n'.length } });
		applyNotesFormat(between.editor, 'table');
		expect(between.editor.state.doc.toString()).toBe('before\n\n|  |  |\n| --- | --- |\n|  |  |\n\nafter');
		await Promise.resolve();
		expect(between.hostEl.querySelector(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="0"]`)?.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);
		expect(activeTableCellText(between.editor)).not.toBeNull();

		const indentedBlank = makeEditor('before\n  ');
		indentedBlank.editor.focus();
		indentedBlank.editor.dispatch({ selection: { anchor: 'before\n  '.length } });
		applyNotesFormat(indentedBlank.editor, 'table');
		expect(indentedBlank.editor.state.doc.toString()).toBe('before\n\n|  |  |\n| --- | --- |\n|  |  |');
		await Promise.resolve();
		expect(indentedBlank.hostEl.querySelector(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="0"]`)?.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);
		expect(activeTableCellText(indentedBlank.editor)).not.toBeNull();
	});

	test('applyNotesFormat table on a non-blank line opens cell (0, 0)', async () => {
		const { editor, hostEl } = makeEditor('before');
		editor.dispatch({ selection: { anchor: 'before'.length } });
		applyNotesFormat(editor, 'table');
		expect(editor.state.doc.toString()).toBe('before\n\n|  |  |\n| --- | --- |\n|  |  |');
		await Promise.resolve();
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="0"]`)?.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);
		expect(activeTableCellText(editor)).not.toBeNull();
		activeTableCellText(editor)!.replaceSelection('Header');
		expect(editor.state.doc.toString()).toBe('before\n\n| Header |  |\n| --- | --- |\n|  |  |');
	});

	test('external shrink removing open cell row closes cell without throwing a re-entrant CM6 error', async () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
		const cell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="2"][data-col="0"]`)!;
		cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		expect(cell.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);

		expect(() => {
			editor.dispatch({
				changes: { from: 0, to: editor.state.doc.length, insert: '| A | B |\n| --- | --- |\n| 1 | 2 |' },
			});
		}).not.toThrow();
		await Promise.resolve();
		expect(activeTableCellText(editor)).toBeNull();
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)).toBeNull();
	});

	test('read-only editor blocks cell edits and Enter removal of empty last row', () => {
		const doc = '| A | B |\n| --- | --- |\n|  |  |';
		const { editor, hostEl } = makeEditor(doc, true);
		const cell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		const cmContent = hostEl.querySelector<HTMLElement>('.princelists-table-cell-editor .cm-content')!;
		cmContent.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		expect(editor.state.doc.toString()).toBe(doc);
	});

	test('0-body-row Enter inserts row 1, Tab/Backspace navigate and delete empty body row, and isComposing is ignored', () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |');
		const headerCell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="0"]`)!;
		headerCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		const cmContent = hostEl.querySelector<HTMLElement>('.princelists-table-cell-editor .cm-content')!;

		// Composing Enter is ignored
		const composing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
		Object.defineProperty(composing, 'isComposing', { value: true });
		cmContent.dispatchEvent(composing);
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |');

		// Regular Enter on 0-body-row table appends row 1
		cmContent.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n|  |  |');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)?.getAttribute('data-row')).toBe('1');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)?.getAttribute('data-col')).toBe('0');

		// Backspace at start of empty body row deletes it and moves to header col 1
		const openContent = hostEl.querySelector<HTMLElement>('.princelists-table-cell-editor .cm-content')!;
		openContent.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="1"]`)?.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);
	});

	test('editing prose above a table updates widget span so later cell edits never corrupt surrounding text', () => {
		const { editor, hostEl } = makeEditor('hello\n\n| A | B |\n| --- | --- |\n| 1 | 2 |');
		editor.dispatch({ changes: { from: 5, to: 5, insert: ' world 12345' } });
		expect(editor.state.doc.toString()).toBe('hello world 12345\n\n| A | B |\n| --- | --- |\n| 1 | 2 |');

		const cell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		activeTableCellText(editor)!.replaceSelection('00');
		expect(editor.state.doc.toString()).toBe('hello world 12345\n\n| A | B |\n| --- | --- |\n| 100 | 2 |');
	});

	test('Tab, Shift+Tab, and ArrowUp/ArrowDown navigate cells and add a row at the last cell', () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const cell00 = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="0"]`)!;
		cell00.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));

		const fireKey = (key: string, shiftKey = false) => {
			const cmContent = hostEl.querySelector<HTMLElement>('.princelists-table-cell-editor .cm-content')!;
			cmContent.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
		};

		fireKey('Tab');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)?.getAttribute('data-col')).toBe('1');
		fireKey('ArrowDown');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)?.getAttribute('data-row')).toBe('1');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)?.getAttribute('data-col')).toBe('1');
		fireKey('Tab');
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |\n|  |  |');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)?.getAttribute('data-row')).toBe('2');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)?.getAttribute('data-col')).toBe('0');
		fireKey('Tab', true);
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)?.getAttribute('data-row')).toBe('1');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)?.getAttribute('data-col')).toBe('1');
		fireKey('ArrowUp');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_OPEN_CLASS}`)?.getAttribute('data-row')).toBe('0');
	});

	test('switching directly from one table to another keeps open-table class and active table state', () => {
		const doc = '| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| C | D |\n| --- | --- |\n| 3 | 4 |';
		const { editor, hostEl } = makeEditor(doc);
		const wraps = Array.from(hostEl.querySelectorAll<HTMLElement>(`.${NOTES_TABLE_CLASS}`));
		expect(wraps).toHaveLength(2);

		const cell1 = wraps[0]!.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		cell1.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		expect(editor.dom.classList.contains(NOTES_HAS_OPEN_TABLE_CLASS)).toBe(true);

		const cell2 = wraps[1]!.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		cell2.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		expect(editor.dom.classList.contains(NOTES_HAS_OPEN_TABLE_CLASS)).toBe(true);
		expect(cell2.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);
		expect(cell1.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(false);
		expect(activeTableCellText(editor)).not.toBeNull();
	});

	test('live readOnly reconfiguration blocks cell edits on already-mounted widgets', () => {
		const doc = '| A | B |\n| --- | --- |\n| 1 | 2 |';
		const { editor, hostEl, setReadOnly } = makeEditor(doc);
		const cell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));

		setReadOnly(true);
		expect(activeTableCellText(editor)!.isReadOnly).toBe(true);
		activeTableCellText(editor)!.replaceSelection('x');
		expect(editor.state.doc.toString()).toBe(doc);

		setReadOnly(false);
		expect(activeTableCellText(editor)!.isReadOnly).toBe(false);
		activeTableCellText(editor)!.replaceSelection('x');
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 1x | 2 |');
	});

	test('beforeinput historyUndo removes newly inserted table and clears activeTable', async () => {
		const { editor, hostEl } = makeEditor('');
		applyNotesFormat(editor, 'table');
		await Promise.resolve();
		const cmContent = hostEl.querySelector<HTMLElement>('.princelists-table-cell-editor .cm-content')!;
		const undoEvent = new Event('beforeinput', { bubbles: true, cancelable: true });
		Object.defineProperty(undoEvent, 'inputType', { value: 'historyUndo' });
		cmContent.dispatchEvent(undoEvent);
		expect(editor.state.doc.toString()).toBe('');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CLASS}`)).toBeNull();
	});

	test('focusout from table scroll wrapper without an open cell closes the notes visit', () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const onClose = vi.fn();
		registerNotesVisitClose(editor, onClose);
		vi.spyOn(document, 'hasFocus').mockReturnValue(true);
		const outside = document.createElement('input');
		document.body.appendChild(outside);
		const wrap = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CLASS}`)!;
		wrap.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
		expect(onClose).toHaveBeenCalledWith(outside);
		outside.remove();
	});

	test('adopts table wrapper into outer editor document for popout windows', () => {
		const popoutDoc = document.implementation.createHTMLDocument('popout');
		const popoutWin = { document: popoutDoc } as unknown as Window;
		Object.defineProperty(popoutDoc, 'defaultView', { value: popoutWin });
		const popoutAddListener = vi.spyOn(popoutDoc, 'addEventListener');
		const outerDom = popoutDoc.createElement('div');
		popoutDoc.body.appendChild(outerDom);
		const children = new Set<{ unload?: () => void }>();
		const view = {
			app: {},
			sourcePath: 'List.md',
			contentEl: outerDom,
			card: null,
			textEditor: null,
			shownMenu: null,
			addChild<T extends { unload?: () => void }>(c: T): T {
				children.add(c);
				return c;
			},
			removeChild(c: { unload?: () => void }): void {
				c.unload?.();
				children.delete(c);
			},
		} as unknown as CardHost;
		const md = '| A | B |\n| --- | --- |\n| 1 | 2 |';
		const outer = { dom: outerDom, state: EditorState.create({ doc: md }) } as unknown as EditorView;
		const widget = new TableWidget(md, 0, md.length, view, 'List.md');
		const wrap = widget.toDOM(outer);

		expect(wrap.doc).toBe(popoutDoc);
		expect(wrap.querySelector<HTMLElement>(`.${NOTES_TABLE_SCROLL_CLASS}`)?.doc).toBe(popoutDoc);
		expect(wrap.querySelector<HTMLElement>('table')?.doc).toBe(popoutDoc);
		expect(popoutAddListener).toHaveBeenCalledWith('focusin', expect.any(Function));

		widget.destroy(wrap);
	});
});
