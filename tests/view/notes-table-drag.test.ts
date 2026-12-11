// @vitest-environment jsdom
import './obsidian-dom';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { CardHost } from '../../src/view/card-host';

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
		addItem(): this {
			return this;
		}
		addSeparator(): this {
			return this;
		}
		onHide(): this {
			return this;
		}
		showAtPosition(): this {
			return this;
		}
	},
	Component: class {
		private cleanups: (() => void)[] = [];
		register(fn: () => void): void {
			this.cleanups.push(fn);
		}
		registerDomEvent(el: EventTarget, type: string, cb: EventListener, options?: boolean | AddEventListenerOptions): void {
			el.addEventListener(type, cb, options);
			this.cleanups.push(() => el.removeEventListener(type, cb, options));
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
const { NOTES_TABLE_CELL_CLASS, NOTES_TABLE_CELL_OPEN_CLASS } = await import('../../src/view/notes-table');
const { TABLE_DRAGGING_CLASS, TABLE_DROP_LINE_CLASS } = await import('../../src/view/notes-table-drag');
const { TABLE_COL_HANDLE_CLASS, TABLE_HANDLE_ACTIVE_CLASS, TABLE_ROW_HANDLE_CLASS } = await import('../../src/view/notes-table-menu');

const openEditors: EditorView[] = [];

function makeEditor(doc: string): { editor: EditorView; hostEl: HTMLElement } {
	const hostEl = document.createElement('div');
	document.body.appendChild(hostEl);
	const children = new Set<{ unload?: () => void }>();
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
			extensions: [drawnBlocksField(view, 'List.md')],
		}),
	});
	openEditors.push(editor);
	return { editor, hostEl };
}

function pointerEvent(type: string, opts: { clientX: number; clientY: number; pointerId?: number; button?: number }): Event {
	const evt = new MouseEvent(type, {
		bubbles: true,
		cancelable: true,
		clientX: opts.clientX,
		clientY: opts.clientY,
		button: opts.button ?? 0,
	});
	Object.defineProperty(evt, 'pointerId', { value: opts.pointerId ?? 1 });
	return evt;
}

afterEach(() => {
	for (const ed of openEditors.splice(0)) {
		ed.destroy();
		ed.dom.parentElement?.remove();
	}
});

describe('table handle drag-and-drop', () => {
	test('drags a body row to a new position and closes any open cell first', () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
		const row1 = hostEl.querySelector<HTMLElement>('tbody tr[data-row="1"]')!;
		const row2 = hostEl.querySelector<HTMLElement>('tbody tr[data-row="2"]')!;
		vi.spyOn(row1, 'getBoundingClientRect').mockReturnValue({ top: 40, bottom: 80, left: 0, right: 200, width: 200, height: 40, x: 0, y: 40, toJSON: () => ({}) });
		vi.spyOn(row2, 'getBoundingClientRect').mockReturnValue({ top: 80, bottom: 120, left: 0, right: 200, width: 200, height: 40, x: 0, y: 80, toJSON: () => ({}) });

		const cell = hostEl.querySelector<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}[data-row="1"][data-col="0"]`)!;
		cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		expect(cell.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(true);

		const handle = hostEl.querySelector<HTMLElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="2"]`)!;
		handle.dispatchEvent(pointerEvent('pointerdown', { clientX: 5, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 5, clientY: 50 }));
		expect(cell.classList.contains(NOTES_TABLE_CELL_OPEN_CLASS)).toBe(false);
		expect(row2.classList.contains(TABLE_DRAGGING_CLASS)).toBe(true);
		expect(handle.classList.contains(TABLE_HANDLE_ACTIVE_CLASS)).toBe(true);
		expect(hostEl.querySelector(`.${TABLE_DROP_LINE_CLASS}`)).not.toBeNull();
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 5, clientY: 50 }));
		expect(hostEl.querySelector(`.${TABLE_DROP_LINE_CLASS}`)).toBeNull();
		expect(hostEl.querySelector(`.${TABLE_DRAGGING_CLASS}`)).toBeNull();
		expect(handle.classList.contains(TABLE_HANDLE_ACTIVE_CLASS)).toBe(false);

		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 3 | 4 |\n| 1 | 2 |');
	});

	test('drags a column to a new position, ignores header row drag, and aborts on Escape', () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const th0 = hostEl.querySelector<HTMLElement>('thead th[data-col="0"]')!;
		const th1 = hostEl.querySelector<HTMLElement>('thead th[data-col="1"]')!;
		vi.spyOn(th0, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 40, left: 0, right: 100, width: 100, height: 40, x: 0, y: 0, toJSON: () => ({}) });
		vi.spyOn(th1, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 40, left: 100, right: 200, width: 100, height: 40, x: 100, y: 0, toJSON: () => ({}) });

		// Header row handle is non-draggable
		const headerHandle = hostEl.querySelector<HTMLElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="0"]`)!;
		headerHandle.dispatchEvent(pointerEvent('pointerdown', { clientX: 5, clientY: 20 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 5, clientY: 80 }));
		expect(headerHandle.dataset.dragged).toBeUndefined();
		expect(hostEl.querySelector(`.${TABLE_DRAGGING_CLASS}`)).toBeNull();
		expect(hostEl.querySelector(`.${TABLE_DROP_LINE_CLASS}`)).toBeNull();
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 5, clientY: 80 }));
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');

		// Escape aborts a column drag
		const col0Handle = hostEl.querySelector<HTMLElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="0"]`)!;
		col0Handle.dispatchEvent(pointerEvent('pointerdown', { clientX: 50, clientY: 5 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 150, clientY: 5 }));
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 150, clientY: 5 }));
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');

		// Completed column drag moves col 0 to col 1
		col0Handle.dispatchEvent(pointerEvent('pointerdown', { clientX: 50, clientY: 5 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 150, clientY: 5 }));
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 150, clientY: 5 }));
		expect(editor.state.doc.toString()).toBe('| B | A |\n| --- | --- |\n| 2 | 1 |');
	});

	test('clears dragged flag on next macrotask so a subsequent click is not swallowed after drag off-handle', async () => {
		const { hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const col0Handle = hostEl.querySelector<HTMLElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="0"]`)!;
		col0Handle.dispatchEvent(pointerEvent('pointerdown', { clientX: 50, clientY: 5 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 5 }));
		expect(col0Handle.dataset.dragged).toBe('1');
		document.dispatchEvent(pointerEvent('pointercancel', { clientX: 80, clientY: 5 }));
		await new Promise((r) => setTimeout(r, 10));
		expect(col0Handle.dataset.dragged).toBeUndefined();
	});

	test('Escape-canceled drag keeps dragged flag until pointerup so releasing over handle does not open menu', async () => {
		const { hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const col0Handle = hostEl.querySelector<HTMLElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="0"]`)!;
		col0Handle.dispatchEvent(pointerEvent('pointerdown', { clientX: 50, clientY: 5 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 5 }));
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		await new Promise((r) => setTimeout(r, 10));
		expect(col0Handle.dataset.dragged).toBe('1');

		document.dispatchEvent(pointerEvent('pointerup', { clientX: 50, clientY: 5 }));
		await new Promise((r) => setTimeout(r, 10));
		expect(col0Handle.dataset.dragged).toBeUndefined();
	});

	test('ignores movement within the 6px drag threshold', () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
		const handle = hostEl.querySelector<HTMLElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="2"]`)!;
		handle.dispatchEvent(pointerEvent('pointerdown', { clientX: 5, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 8, clientY: 103 }));
		expect(handle.dataset.dragged).toBeUndefined();
		expect(hostEl.querySelector(`.${TABLE_DROP_LINE_CLASS}`)).toBeNull();
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 8, clientY: 103 }));
		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
	});

	test('keeps active drag when a second pointer touches another handle and targets uneven row spans', () => {
		const { editor, hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
		const row1 = hostEl.querySelector<HTMLElement>('tbody tr[data-row="1"]')!;
		const row2 = hostEl.querySelector<HTMLElement>('tbody tr[data-row="2"]')!;
		vi.spyOn(row1, 'getBoundingClientRect').mockReturnValue({ top: 40, bottom: 240, left: 0, right: 200, width: 200, height: 200, x: 0, y: 40, toJSON: () => ({}) });
		vi.spyOn(row2, 'getBoundingClientRect').mockReturnValue({ top: 240, bottom: 280, left: 0, right: 200, width: 200, height: 40, x: 0, y: 240, toJSON: () => ({}) });

		const handle1 = hostEl.querySelector<HTMLElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="1"]`)!;
		const handle2 = hostEl.querySelector<HTMLElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="2"]`)!;
		handle2.dispatchEvent(pointerEvent('pointerdown', { clientX: 5, clientY: 260, pointerId: 1 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 5, clientY: 220, pointerId: 1 }));
		handle1.dispatchEvent(pointerEvent('pointerdown', { clientX: 5, clientY: 100, pointerId: 2 }));
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 5, clientY: 220, pointerId: 1 }));

		expect(editor.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 3 | 4 |\n| 1 | 2 |');
	});

	test('capture-phase Escape stops propagation before descendant listeners run', () => {
		const { hostEl } = makeEditor('| A | B |\n| --- | --- |\n| 1 | 2 |');
		const onEscape = vi.fn();
		hostEl.addEventListener('keydown', onEscape);
		const col0Handle = hostEl.querySelector<HTMLElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="0"]`)!;
		col0Handle.dispatchEvent(pointerEvent('pointerdown', { clientX: 50, clientY: 5 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 5 }));
		col0Handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

		expect(onEscape).not.toHaveBeenCalled();
	});
});
