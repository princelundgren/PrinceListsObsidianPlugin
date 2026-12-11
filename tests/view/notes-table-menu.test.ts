// @vitest-environment jsdom
import './obsidian-dom';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { CardHost } from '../../src/view/card-host';

interface CapturedItem {
	title: string;
	disabled: boolean;
	checked: boolean;
	click?: () => void;
}

let lastMenuItems: CapturedItem[] = [];
let lastMenuHideCallbacks: (() => void)[] = [];

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false, isPhone: false },
	Keymap: { isModifier: () => false },
	Notice: class {},
	Modal: class {},
	ItemView: class {},
	MarkdownRenderChild: class {},
	AbstractInputSuggest: class {},
	FuzzySuggestModal: class {},
	Menu: class {
		items: CapturedItem[] = [];
		addItem(cb: (item: unknown) => void): this {
			const entry: CapturedItem = { title: '', disabled: false, checked: false };
			const api = {
				setTitle: (t: string) => {
					entry.title = t;
					return api;
				},
				setIcon: () => api,
				setDisabled: (d: boolean) => {
					entry.disabled = d;
					return api;
				},
				setChecked: (c: boolean) => {
					entry.checked = c;
					return api;
				},
				onClick: (fn: () => void) => {
					entry.click = fn;
					return api;
				},
			};
			cb(api);
			this.items.push(entry);
			return this;
		}
		addSeparator(): this {
			return this;
		}
		onHide(cb: () => void): this {
			lastMenuHideCallbacks.push(cb);
			return this;
		}
		showAtPosition(): this {
			lastMenuItems = this.items;
			return this;
		}
		showAtMouseEvent(): this {
			lastMenuItems = this.items;
			return this;
		}
	},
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
const { NOTES_TABLE_CELL_CLASS, NOTES_TABLE_CELL_OPEN_CLASS, tableCellContextAt } = await import('../../src/view/notes-table');
const {
	addTableCellMenuItems,
	TABLE_ADD_COL_CLASS,
	TABLE_ADD_ROW_CLASS,
	TABLE_COL_HANDLE_CLASS,
	TABLE_HANDLE_ACTIVE_CLASS,
	TABLE_HIGHLIGHT_CLASS,
	TABLE_ROW_HANDLE_CLASS,
} = await import('../../src/view/notes-table-menu');
const { showTextMenu } = await import('../../src/view/text-menu');
const { NOTES_CODEMIRROR_CLASS } = await import('../../src/view/notes-editor');
const { Menu } = await import('obsidian');

const openEditors: EditorView[] = [];

function makeEditor(doc: string): { editor: EditorView; hostEl: HTMLElement; setReadOnly: (locked: boolean) => void } {
	const hostEl = document.createElement('div');
	document.body.appendChild(hostEl);
	const children = new Set<{ unload?: () => void }>();
	const readOnlyCompartment = new Compartment();
	const view = {
		app: {},
		sourcePath: 'List.md',
		contentEl: hostEl,
		card: null,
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
			extensions: [readOnlyCompartment.of(EditorState.readOnly.of(false)), drawnBlocksField(view, 'List.md')],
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
	lastMenuItems = [];
	lastMenuHideCallbacks = [];
	for (const ed of openEditors.splice(0)) {
		ed.destroy();
		ed.dom.parentElement?.remove();
	}
});

describe('table plus buttons and handle menus', () => {
	test('plus buttons append a column or row and open the new cell', () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		hostEl.querySelector<HTMLButtonElement>(`.${TABLE_ADD_COL_CLASS}`)!.click();
		expect(editor.state.doc.toString()).toBe('| A | B |  |\n| --- | --- | --- |\n| 1 | 2 |  |');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_CLASS}[data-row="0"][data-col="2"]`)?.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(
			true,
		);

		hostEl.querySelector<HTMLButtonElement>(`.${TABLE_ADD_ROW_CLASS}`)!.click();
		expect(editor.state.doc.toString()).toBe('| A | B |  |\n| --- | --- | --- |\n| 1 | 2 |  |\n|  |  |  |');
		expect(hostEl.querySelector(`.${NOTES_TABLE_CELL_CLASS}[data-row="2"][data-col="0"]`)?.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(
			true,
		);
	});

	test('header row menu offers only Insert row below and Duplicate row (as row 1)', () => {
		const { editor, hostEl } = makeEditor('| H1 | H2 |\n| --- | --- |\n| 1 | 2 |');
		hostEl.querySelector<HTMLButtonElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="0"]`)!.click();
		expect(lastMenuItems.map((i) => i.title)).toEqual(['Insert row below', 'Duplicate row']);

		lastMenuItems.find((i) => i.title === 'Duplicate row')!.click!();
		expect(editor.state.doc.toString()).toBe('| H1 | H2 |\n| --- | --- |\n| H1 | H2 |\n| 1 | 2 |');
	});

	test('column menu toggles and resets alignment without closing an open cell, and disables Delete at 1 column', () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const cell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));

		hostEl.querySelector<HTMLButtonElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="0"]`)!.click();
		const alignCenter = lastMenuItems.find((i) => i.title === 'Align center')!;
		expect(alignCenter.checked).toBe(false);
		alignCenter.click!();
		expect(editor.state.doc.toString()).toBe('| A | B |\n| :---: | --- |\n| 1 | 2 |');
		expect(cell.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);

		// Clicking active alignment resets to none
		hostEl.querySelector<HTMLButtonElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="0"]`)!.click();
		const alignCenterActive = lastMenuItems.find((i) => i.title === 'Align center')!;
		expect(alignCenterActive.checked).toBe(true);
		alignCenterActive.click!();
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');

		// Delete column 1 leaves 1 column, then Delete column is disabled
		hostEl.querySelector<HTMLButtonElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="1"]`)!.click();
		lastMenuItems.find((i) => i.title === 'Delete column')!.click!();
		expect(editor.state.doc.toString()).toBe('| A |\n| --- |\n| 1 |');

		hostEl.querySelector<HTMLButtonElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="0"]`)!.click();
		expect(lastMenuItems.find((i) => i.title === 'Delete column')!.disabled).toBe(true);
	});

	test('pressing or clicking a handle highlights its row or column and clears on release or menu hide', () => {
		const { hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const row1Handle = hostEl.querySelector<HTMLButtonElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="1"]`)!;
		const row1 = hostEl.querySelector<HTMLElement>('tbody tr[data-row="1"]')!;

		row1Handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
		expect(row1.classList.contains(TABLE_HIGHLIGHT_CLASS)).toBe(true);
		expect(row1Handle.classList.contains(TABLE_HANDLE_ACTIVE_CLASS)).toBe(true);

		document.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, cancelable: true, button: 0 }));
		expect(row1.classList.contains(TABLE_HIGHLIGHT_CLASS)).toBe(false);
		expect(row1Handle.classList.contains(TABLE_HANDLE_ACTIVE_CLASS)).toBe(false);

		// Clicking column handle highlights all cells in that column until menu hides
		const col1Handle = hostEl.querySelector<HTMLButtonElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="1"]`)!;
		col1Handle.click();
		const col1Cells = Array.from(hostEl.querySelectorAll<HTMLElement>('th[data-col="1"], td[data-col="1"]'));
		expect(col1Cells.every((el) => el.classList.contains(TABLE_HIGHLIGHT_CLASS))).toBe(true);
		expect(col1Handle.classList.contains(TABLE_HANDLE_ACTIVE_CLASS)).toBe(true);

		for (const cb of lastMenuHideCallbacks) cb();
		expect(col1Cells.every((el) => !el.classList.contains(TABLE_HIGHLIGHT_CLASS))).toBe(true);
		expect(col1Handle.classList.contains(TABLE_HANDLE_ACTIVE_CLASS)).toBe(false);
	});

	test('column menu sorts rows A-Z and Z-A', () => {
		const { editor, hostEl } = makeEditor('| Item | Qty |\n| --- | --- |\n| Pear | 10 |\n| Apple | 2 |');
		hostEl.querySelector<HTMLButtonElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="0"]`)!.click();
		lastMenuItems.find((i) => i.title === 'Sort by column A-Z')!.click!();
		expect(editor.state.doc.toString()).toBe('| Item | Qty |\n| --- | --- |\n| Apple | 2 |\n| Pear | 10 |');

		hostEl.querySelector<HTMLButtonElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="0"]`)!.click();
		lastMenuItems.find((i) => i.title === 'Sort by column Z-A')!.click!();
		expect(editor.state.doc.toString()).toBe('| Item | Qty |\n| --- | --- |\n| Pear | 10 |\n| Apple | 2 |');
	});

	test('cell context menu exposes Row…, Column…, and Sort by column A-Z / Z-A', () => {
		const { editor, hostEl } = makeEditor('| Item | Qty |\n| --- | --- |\n| Pear | 10 |\n| Apple | 2 |');
		editor.dom.classList.add(NOTES_CODEMIRROR_CLASS);
		const cell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		const view = { contentEl: hostEl, shownMenu: null, card: null } as unknown as CardHost;
		const handled = showTextMenu(view, new MouseEvent('contextmenu', { clientX: 20, clientY: 30, cancelable: true }), cell);
		expect(handled).toBe(true);
		expect(lastMenuItems.map((i) => i.title)).toEqual(['Row…', 'Column…', 'Sort by column A-Z', 'Sort by column Z-A']);

		const ctx = tableCellContextAt(cell)!;
		expect(ctx).not.toBeNull();
		const menu = new Menu();
		addTableCellMenuItems(menu, ctx.host, ctx.row, ctx.col, new MouseEvent('contextmenu', { clientX: 20, clientY: 30 }));
		menu.showAtPosition({ x: 20, y: 30 });
		expect(lastMenuItems.map((i) => i.title)).toEqual(['Row…', 'Column…', 'Sort by column A-Z', 'Sort by column Z-A']);

		lastMenuItems.find((i) => i.title === 'Row…')!.click!();
		expect(lastMenuItems.map((i) => i.title)).toContain('Delete row');

		lastMenuItems.find((i) => i.title === 'Delete row')!.click!();
		expect(editor.state.doc.toString()).toBe('| Item | Qty |\n| --- | --- |\n| Apple | 2 |');
	});

	test('touch press-and-hold keeps axis highlight after finger lifts until menu hides', () => {
		vi.useFakeTimers();
		try {
			const { hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
			const row1Handle = hostEl.querySelector<HTMLButtonElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="1"]`)!;
			const row1 = hostEl.querySelector<HTMLElement>('tbody tr[data-row="1"]')!;
			const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 });
			Object.defineProperty(down, 'pointerType', { value: 'touch' });
			row1Handle.dispatchEvent(down);
			expect(row1.classList.contains(TABLE_HIGHLIGHT_CLASS)).toBe(true);

			vi.advanceTimersByTime(360);
			document.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, cancelable: true, button: 0 }));
			expect(row1.classList.contains(TABLE_HIGHLIGHT_CLASS)).toBe(true);
			expect(row1Handle.classList.contains(TABLE_HANDLE_ACTIVE_CLASS)).toBe(true);

			for (const cb of lastMenuHideCallbacks) cb();
			expect(row1.classList.contains(TABLE_HIGHLIGHT_CLASS)).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});

	test('touch pointermove outside tableEl cancels press-and-hold timer before menu opens', () => {
		vi.useFakeTimers();
		try {
			const { hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
			const row1Handle = hostEl.querySelector<HTMLButtonElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="1"]`)!;
			const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 });
			Object.defineProperty(down, 'pointerType', { value: 'touch' });
			row1Handle.dispatchEvent(down);

			// Move > 6px on document (outside tableEl, as happens when dragging from outer gutter)
			const move = new MouseEvent('pointermove', { bubbles: true, cancelable: true, clientX: 5, clientY: 25 });
			document.dispatchEvent(move);
			vi.advanceTimersByTime(400);
			expect(lastMenuItems).toEqual([]);
		} finally {
			vi.useRealTimers();
		}
	});

	test('live readOnly reconfiguration disables table controls on already-mounted widgets', () => {
		const { hostEl, setReadOnly } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const addRow = hostEl.querySelector<HTMLButtonElement>(`.${TABLE_ADD_ROW_CLASS}`)!;
		const handle = hostEl.querySelector<HTMLButtonElement>(`.${TABLE_ROW_HANDLE_CLASS}`)!;
		expect(addRow.disabled).toBe(false);
		expect(handle.disabled).toBe(false);

		setReadOnly(true);
		expect(addRow.disabled).toBe(true);
		expect(handle.disabled).toBe(true);

		setReadOnly(false);
		expect(addRow.disabled).toBe(false);
		expect(handle.disabled).toBe(false);
	});

	test('showTextMenu handles open cell, read-only closed cell, handle targets, and disabled sort on 1-body-row table', () => {
		const { editor, hostEl, setReadOnly } = makeEditor('| Item | Qty |\n| --- | --- |\n| Pear | 10 |');
		editor.dom.classList.add(NOTES_CODEMIRROR_CLASS);
		const view = { contentEl: hostEl, shownMenu: null, card: null } as unknown as CardHost;
		const cell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		const handle = hostEl.querySelector<HTMLButtonElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="1"]`)!;

		// Handle target is ignored by showTextMenu (handled by table-menu's own contextmenu listener)
		expect(showTextMenu(view, new MouseEvent('contextmenu', { clientX: 20, clientY: 30, cancelable: true }), handle)).toBe(false);

		// 1-body-row table disables Sort by column A-Z / Z-A
		expect(showTextMenu(view, new MouseEvent('contextmenu', { clientX: 20, clientY: 30, cancelable: true }), cell)).toBe(true);
		expect(lastMenuItems.find((i) => i.title === 'Sort by column A-Z')?.disabled).toBe(true);
		expect(lastMenuItems.find((i) => i.title === 'Sort by column Z-A')?.disabled).toBe(true);

		// Open cell editor shows formatting/clipboard items plus table Row/Column/Sort items
		cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		const openEditor = cell.querySelector<HTMLElement>('.princelists-table-cell-editor')!;
		expect(showTextMenu(view, new MouseEvent('contextmenu', { clientX: 20, clientY: 30, cancelable: true }), openEditor)).toBe(true);
		expect(lastMenuItems.map((i) => i.title)).toEqual(
			expect.arrayContaining(['Bold', 'Copy', 'Row…', 'Column…', 'Sort by column A-Z', 'Sort by column Z-A']),
		);

		// Read-only closed cell returns false
		editor.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		setReadOnly(true);
		const closedCell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="1"]`)!;
		expect(showTextMenu(view, new MouseEvent('contextmenu', { clientX: 20, clientY: 30, cancelable: true }), closedCell)).toBe(false);
	});

	test('touch-hold followed by contextmenu does not reopen menu or wipe axis highlight', () => {
		vi.useFakeTimers();
		try {
			const { hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
			const row1Handle = hostEl.querySelector<HTMLButtonElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="1"]`)!;
			const row1 = hostEl.querySelector<HTMLElement>('tbody tr[data-row="1"]')!;
			const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 });
			Object.defineProperty(down, 'pointerType', { value: 'touch' });
			row1Handle.dispatchEvent(down);
			vi.advanceTimersByTime(360);
			lastMenuItems = [];
			row1Handle.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
			expect(lastMenuItems).toEqual([]);
			expect(row1.classList.contains(TABLE_HIGHLIGHT_CLASS)).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});
});
