import { StateEffect } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import { Component } from 'obsidian';
import {
	deleteTableRow,
	editTableCell,
	insertTableRow,
	isTableRowEmpty,
	parseTable,
	type ParsedTable,
	type TableAlign,
} from '../core/table';
import type { CardHost } from './card-host';
import { targetOf } from './dom';
import type { EditableText } from './editable-text';
import { renderInline } from './notes';
import { CellEditorController, runOuterHistory } from './notes-table-cell';
import { onElementWindow } from './window-return';

export const NOTES_TABLE_CLASS = 'princelists-table-wrap';
export const NOTES_TABLE_SCROLL_CLASS = 'princelists-table-scroll';
export const NOTES_TABLE_GRID_CLASS = 'princelists-table-grid';
export const NOTES_TABLE_CELL_CLASS = 'princelists-table-cell';
export const NOTES_TABLE_CELL_OPEN_CLASS = 'is-open';
export const NOTES_HAS_OPEN_TABLE_CLASS = 'princelists-has-open-table';

export interface OpenCellRequest {
	from: number;
	row: number;
	col: number;
}

export interface ActiveTableSpan {
	from: number;
	to: number;
}

/** Dispatched on the outer editor to immediately open cell (row, col) of the table at `from`. */
export const openTableCellEffect = StateEffect.define<OpenCellRequest | null>();
/** Dispatched on the outer editor when a table cell opens or closes, keeping its widget mounted. */
export const activeTableEffect = StateEffect.define<ActiveTableSpan | null>();

export interface TableControllerHost {
	readonly view: CardHost;
	readonly outer: EditorView;
	readonly wrap: HTMLElement;
	readonly scroll: HTMLElement;
	readonly grid: HTMLElement;
	readonly tableEl: HTMLTableElement;
	readonly component: Component;
	currentTable(): ParsedTable | null;
	currentSpan(): ActiveTableSpan;
	openCell(row: number, col: number, atEnd?: boolean): void;
	closeCell(focusOuter?: boolean): void;
	applyMutation(mutate: (lines: readonly string[]) => string[] | null, nextOpen?: { row: number; col: number } | null): boolean;
}

export type TableDecorator = (host: TableControllerHost) => { refresh: (table: ParsedTable) => void; destroy?: () => void };

const tableDecorators: TableDecorator[] = [];

export function registerTableDecorator(decorator: TableDecorator): void {
	if (!tableDecorators.includes(decorator)) tableDecorators.push(decorator);
}

const activeControllerByEditor = new WeakMap<EditorView, TableController>();
const visitCloseByEditor = new WeakMap<EditorView, (related: HTMLElement | null) => void>();
const lastTableByDoc = new WeakMap<Document, { editor: EditorView; ctrl: TableController }>();

export function registerNotesVisitClose(editor: EditorView, closeVisit: (related: HTMLElement | null) => void): void {
	visitCloseByEditor.set(editor, closeVisit);
}

export function hasNotesFocus(editor: EditorView | null | undefined): boolean {
	if (!editor) return false;
	return editor.hasFocus || activeControllerByEditor.has(editor);
}

export function isTableWidgetEvent(editor: EditorView, target: Node | null): boolean {
	if (!target || !editor.dom.contains(target)) return false;
	const el = target.instanceOf(Element) ? target : target.parentElement;
	return el?.closest(`.${NOTES_TABLE_CLASS}`) !== null;
}

export function activeTableCellText(editor: EditorView): EditableText | null {
	const ctrl = activeControllerByEditor.get(editor);
	if (!ctrl) return null;
	return ctrl.asEditableText();
}

export function canEditActiveTableAsMarkdown(doc: Document): boolean {
	const entry = lastTableByDoc.get(doc);
	return Boolean(entry && entry.editor.dom.isConnected && entry.ctrl.wrap.isConnected && entry.ctrl.wrap.doc === doc);
}

export function editActiveTableAsMarkdown(doc: Document): boolean {
	const entry = lastTableByDoc.get(doc);
	if (!entry || !entry.editor.dom.isConnected || !entry.ctrl.wrap.isConnected || entry.ctrl.wrap.doc !== doc) return false;
	const { editor, ctrl: targetCtrl } = entry;
	const ctrl = activeControllerByEditor.get(editor);
	if (ctrl) ctrl.closeCell(false);
	const pos = Math.min(targetCtrl.currentSpan().from, editor.state.doc.length);
	editor.dispatch({
		selection: { anchor: pos },
		effects: activeTableEffect.of(null),
		scrollIntoView: true,
	});
	editor.focus();
	return true;
}

export function clearLastTableForEditor(editor: EditorView): void {
	const doc = editor.dom.doc;
	if (lastTableByDoc.get(doc)?.editor === editor) lastTableByDoc.delete(doc);
}

const controllers = new WeakMap<HTMLElement, TableController>();

export function tableCellContextAt(target: HTMLElement): { host: TableControllerHost; row: number; col: number } | null {
	const cell = target.closest<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}`);
	if (!cell) return null;
	const wrap = cell.closest<HTMLElement>(`.${NOTES_TABLE_CLASS}`);
	const ctrl = wrap ? controllers.get(wrap) : null;
	if (!ctrl) return null;
	const row = Number(cell.dataset.row);
	const col = Number(cell.dataset.col);
	if (Number.isNaN(row) || Number.isNaN(col)) return null;
	return { host: ctrl, row, col };
}

export class TableWidget extends WidgetType {
	constructor(
		readonly rawMarkdown: string,
		readonly from: number,
		readonly to: number,
		private readonly view: CardHost,
		private readonly sourcePath: string,
		readonly pendingOpen: OpenCellRequest | null = null,
		readonly readOnly = false,
	) {
		super();
	}

	eq(other: TableWidget): boolean {
		return (
			other.rawMarkdown === this.rawMarkdown &&
			other.from === this.from &&
			other.to === this.to &&
			other.readOnly === this.readOnly &&
			other.pendingOpen === null &&
			this.pendingOpen === null
		);
	}

	toDOM(outer: EditorView): HTMLElement {
		const ctrl = new TableController(this.view, this.sourcePath, outer, this.rawMarkdown, { from: this.from, to: this.to });
		controllers.set(ctrl.wrap, ctrl);
		queueMicrotask(() => {
			if (ctrl.wrap.isConnected) this.view.markdownRendered?.(ctrl.wrap);
		});
		if (this.pendingOpen) {
			const req = this.pendingOpen;
			queueMicrotask(() => {
				if (ctrl.wrap.isConnected) ctrl.openCell(req.row, req.col, true);
			});
		}
		return ctrl.wrap;
	}

	updateDOM(dom: HTMLElement, outer: EditorView): boolean {
		const ctrl = controllers.get(dom);
		if (!ctrl) return false;
		ctrl.sync(outer, this.rawMarkdown, { from: this.from, to: this.to });
		if (this.pendingOpen) {
			const req = this.pendingOpen;
			queueMicrotask(() => {
				if (ctrl.wrap.isConnected) ctrl.openCell(req.row, req.col, true);
			});
		}
		return true;
	}

	destroy(dom: HTMLElement): void {
		const ctrl = controllers.get(dom);
		ctrl?.destroy();
		controllers.delete(dom);
		this.view.findPaint?.forget(dom);
	}

	ignoreEvent(event: Event): boolean {
		if (event.type === 'mousedown') {
			const press = event as MouseEvent;
			if (press.shiftKey || press.ctrlKey || press.metaKey || press.altKey) return false;
		}
		return true;
	}
}

class TableController implements TableControllerHost {
	readonly wrap: HTMLElement;
	readonly scroll: HTMLElement;
	readonly grid: HTMLElement;
	readonly tableEl: HTMLTableElement;
	readonly component: Component;
	private rawMarkdown: string;
	private span: ActiveTableSpan;
	private table: ParsedTable | null;
	private openPos: { row: number; col: number } | null = null;
	private pendingOpenAfterMutation: { row: number; col: number } | null = null;
	private cellEditor: CellEditorController;
	private cellComponents = new Map<HTMLElement, Component>();
	private decoratorInstances: { refresh: (table: ParsedTable) => void; destroy?: () => void }[] = [];
	private isTransitioning = false;

	constructor(
		readonly view: CardHost,
		private readonly sourcePath: string,
		public outer: EditorView,
		rawMarkdown: string,
		span: ActiveTableSpan,
	) {
		this.rawMarkdown = rawMarkdown;
		this.span = span;
		this.table = parseTable(rawMarkdown.split('\n'));
		this.component = view.addChild(new Component());
		const wrap = createDiv({ cls: NOTES_TABLE_CLASS });
		this.wrap = wrap.doc === outer.dom.doc ? wrap : outer.dom.doc.adoptNode(wrap);
		this.scroll = this.wrap.createDiv({
			cls: NOTES_TABLE_SCROLL_CLASS,
			attr: { role: 'region', 'aria-label': 'Table', tabindex: '0' },
		});
		this.grid = this.scroll.createDiv({ cls: NOTES_TABLE_GRID_CLASS });
		this.tableEl = this.grid.createEl('table', { cls: 'princelists-table' });

		this.cellEditor = new CellEditorController({
			currentText: () => this.cellDisplay(this.openPos?.row ?? 0, this.openPos?.col ?? 0),
			onEdit: (nextText) => this.handleCellEdit(nextText),
			onTab: (shift) => this.handleTab(shift),
			onEnter: (isPhone) => this.handleEnter(isPhone),
			onArrow: (dir) => this.handleArrow(dir),
			onBackspaceStart: () => this.handleBackspaceStart(),
			onEscape: () => this.handleEscape(),
			onUndo: (isRedo) => {
				runOuterHistory(this.outer, isRedo);
				if (!this.wrap.isConnected && this.outer.dom.isConnected) this.outer.focus();
			},
		});

		this.renderAll();
		for (const factory of tableDecorators) {
			const inst = factory(this);
			this.decoratorInstances.push(inst);
			if (this.table) inst.refresh(this.table);
		}

		this.component.registerDomEvent(this.wrap, 'mousedown', (evt) => this.onMouseDown(evt));
		this.component.registerDomEvent(this.wrap, 'focusout', (evt) => {
			if (this.isTransitioning || this.view.shownMenu !== null) return;
			if (!this.wrap.doc.hasFocus()) return;
			const related = evt.relatedTarget as Node | null;
			const el = related?.instanceOf(HTMLElement) ? related : null;
			if (el && isObsidianModal(el)) return;
			if (el && this.wrap.contains(el)) {
				if (el === this.scroll && this.openPos) this.closeCell(false);
				return;
			}
			if (this.openPos) this.closeCell(false);
			if (!el || !this.outer.dom.contains(el)) visitCloseByEditor.get(this.outer)?.(el);
		});
		onElementWindow(this.component, this.wrap, (win) => {
			this.component.registerDomEvent(win.document, 'focusin', (evt) => {
				if (this.wrap.win === win) this.onDocFocusIn(evt);
			});
		});
	}

	currentTable(): ParsedTable | null {
		return this.table;
	}

	currentSpan(): ActiveTableSpan {
		return this.span;
	}

	sync(outer: EditorView, rawMarkdown: string, span: ActiveTableSpan): void {
		this.outer = outer;
		this.span = span;
		const prevTable = this.table;
		this.rawMarkdown = rawMarkdown;
		this.table = parseTable(rawMarkdown.split('\n'));
		this.cellEditor.setReadOnly(outer.state.readOnly);
		if (!this.table) {
			this.closeCell(true, true);
			return;
		}
		const resized = !prevTable || prevTable.rows.length !== this.table.rows.length || prevTable.colCount !== this.table.colCount;
		if (resized && this.pendingOpenAfterMutation && this.openPos) {
			this.openPos = { ...this.pendingOpenAfterMutation };
		}
		if (this.openPos && (this.openPos.row >= this.table.rows.length || this.openPos.col >= this.table.colCount)) {
			this.closeCell(false, true);
			if (this.wrap.isConnected) this.scroll.focus();
		}
		if (resized) {
			this.rebuildKeepingOpen();
		} else {
			this.patchCells(prevTable, this.table);
		}
		for (const dec of this.decoratorInstances) dec.refresh(this.table);
	}

	openCell(row: number, col: number, atEnd = true): void {
		if (!this.table) return;
		if (row < 0 || row >= this.table.rows.length || col < 0 || col >= this.table.colCount) return;
		const targetEl = this.cellElement(row, col);
		if (!targetEl) return;

		const prev = this.openPos;
		if (prev && prev.row === row && prev.col === col && this.cellEditor.view) {
			this.cellEditor.focus();
			return;
		}

		this.isTransitioning = true;
		try {
			const prevCellEl = prev ? this.cellElement(prev.row, prev.col) : null;
			this.openPos = { row, col };
			activeControllerByEditor.set(this.outer, this);
			this.outer.dom.addClass(NOTES_HAS_OPEN_TABLE_CLASS);
			lastTableByDoc.set(this.wrap.doc, { editor: this.outer, ctrl: this });
			this.outer.dispatch({ effects: activeTableEffect.of({ ...this.span }) });

			this.clearCellRender(targetEl);
			targetEl.addClass(NOTES_TABLE_CELL_OPEN_CLASS);
			this.cellEditor.mount(targetEl, this.cellDisplay(row, col), this.outer.state.readOnly, atEnd);

			if (prev && prevCellEl && prevCellEl !== targetEl) {
				prevCellEl.removeClass(NOTES_TABLE_CELL_OPEN_CLASS);
				this.renderCell(prevCellEl, this.cellDisplay(prev.row, prev.col));
			}
		} finally {
			this.isTransitioning = false;
		}
	}

	closeCell(focusOuter = false, deferOuterDispatch = false): void {
		const prev = this.openPos;
		if (!prev) return;
		this.openPos = null;
		const cellEl = this.cellEditor.detach();
		if (activeControllerByEditor.get(this.outer) === this) {
			activeControllerByEditor.delete(this.outer);
			this.outer.dom.removeClass(NOTES_HAS_OPEN_TABLE_CLASS);
		}
		if (cellEl) {
			cellEl.removeClass(NOTES_TABLE_CELL_OPEN_CLASS);
			this.renderCell(cellEl, this.cellDisplay(prev.row, prev.col));
		}
		if (!this.outer.dom.isConnected) return;
		const dispatchClose = () => {
			if (!this.outer.dom.isConnected || this.openPos || activeControllerByEditor.has(this.outer)) return;
			this.outer.dispatch({ effects: activeTableEffect.of(null) });
			if (focusOuter) this.outer.focus();
		};
		if (deferOuterDispatch) queueMicrotask(dispatchClose);
		else dispatchClose();
	}

	applyMutation(mutate: (lines: readonly string[]) => string[] | null, nextOpen?: { row: number; col: number } | null): boolean {
		if (this.outer.state.readOnly) return false;
		const lines = this.rawMarkdown.split('\n');
		const nextLines = mutate(lines);
		if (!nextLines) return false;
		const nextText = nextLines.join('\n');
		if (nextText === this.rawMarkdown) return true;
		const beforeDoc = this.outer.state.doc;
		const from = this.span.from;
		const to = this.span.to;
		this.pendingOpenAfterMutation = nextOpen ?? null;
		try {
			this.outer.dispatch({
				changes: { from, to, insert: nextText },
				userEvent: 'input',
			});
		} finally {
			this.pendingOpenAfterMutation = null;
		}
		const changed = !this.outer.state.doc.eq(beforeDoc);
		if (changed && nextOpen && this.wrap.isConnected && (this.openPos?.row !== nextOpen.row || this.openPos.col !== nextOpen.col)) {
			this.openCell(nextOpen.row, nextOpen.col, true);
		}
		return changed;
	}

	asEditableText(): EditableText {
		return {
			isReadOnly: this.outer.state.readOnly,
			takesLists: false,
			selectedText: () => this.cellEditor.selectedText(),
			holdSelection: () => {
				const pos = this.openPos ? { ...this.openPos } : null;
				const sel = this.cellEditor.selection();
				return () => {
					if (!pos || !this.wrap.isConnected) return;
					this.openCell(pos.row, pos.col, true);
					this.cellEditor.setSelection(sel.from, sel.to);
				};
			},
			replaceSelection: (text) => this.cellEditor.replaceSelection(text),
			pastePictures: () => undefined,
			format: (format) => this.cellEditor.applyFormat(format),
			focus: () => this.cellEditor.focus(),
		};
	}

	destroy(): void {
		if (activeControllerByEditor.get(this.outer) === this) {
			activeControllerByEditor.delete(this.outer);
			this.outer.dom.removeClass(NOTES_HAS_OPEN_TABLE_CLASS);
		}
		if (lastTableByDoc.get(this.wrap.doc)?.ctrl === this) lastTableByDoc.delete(this.wrap.doc);
		this.openPos = null;
		this.cellEditor.destroy();
		for (const dec of this.decoratorInstances) dec.destroy?.();
		this.decoratorInstances = [];
		this.clearAllCellComponents();
		this.view.removeChild(this.component);
	}

	private onMouseDown(evt: MouseEvent): void {
		if (evt.button !== 0 || evt.shiftKey || evt.ctrlKey || evt.metaKey || evt.altKey) return;
		const target = targetOf(evt);
		if (!target) return;
		if (target.closest('a, button, .princelists-table-handle')) return;
		const cell = target.closest<HTMLElement>(`.${NOTES_TABLE_CELL_CLASS}`);
		if (!cell || !this.tableEl.contains(cell)) return;
		const row = Number(cell.dataset.row);
		const col = Number(cell.dataset.col);
		if (Number.isNaN(row) || Number.isNaN(col)) return;
		if (this.openPos?.row === row && this.openPos?.col === col) {
			if (!this.cellEditor.view?.dom.contains(target)) {
				evt.preventDefault();
				this.cellEditor.focus();
			}
			return;
		}
		evt.preventDefault();
		this.openCell(row, col, true);
	}

	private onDocFocusIn(evt: FocusEvent): void {
		const target = evt.targetNode;
		if (!target || this.isTransitioning || this.view.shownMenu !== null) return;
		if (this.wrap.contains(target)) return;
		const el = target.instanceOf(HTMLElement) ? target : null;
		if (el && isObsidianModal(el)) return;
		if (this.openPos) {
			this.closeCell(false);
			if (!this.outer.dom.contains(target)) visitCloseByEditor.get(this.outer)?.(el);
		} else if (lastTableByDoc.get(this.wrap.doc)?.editor === this.outer && !this.outer.dom.contains(target)) {
			clearLastTableForEditor(this.outer);
		}
	}

	private handleCellEdit(nextText: string): boolean {
		if (!this.openPos) return false;
		const { row, col } = this.openPos;
		return this.applyMutation((lines) => editTableCell(lines, row, col, nextText));
	}

	private handleTab(shift: boolean): void {
		if (!this.openPos || !this.table) return;
		const { row, col } = this.openPos;
		const { colCount, rows } = this.table;
		if (shift) {
			if (col > 0) this.openCell(row, col - 1, true);
			else if (row > 0) this.openCell(row - 1, colCount - 1, true);
			else this.exitOuter('before');
			return;
		}
		if (col + 1 < colCount) this.openCell(row, col + 1, true);
		else if (row + 1 < rows.length) this.openCell(row + 1, 0, true);
		else this.applyMutation((lines) => insertTableRow(lines, rows.length), { row: rows.length, col: 0 });
	}

	private handleEnter(isPhone: boolean): void {
		if (!this.openPos || !this.table) return;
		const { row, col } = this.openPos;
		const { rows } = this.table;
		if (isPhone) {
			this.applyMutation((lines) => insertTableRow(lines, row + 1), { row: row + 1, col });
			return;
		}
		if (rows.length === 1) {
			this.applyMutation((lines) => insertTableRow(lines, 1), { row: 1, col });
			return;
		}
		if (row + 1 < rows.length) {
			this.openCell(row + 1, col, true);
			return;
		}
		if (!isTableRowEmpty(this.table, row)) {
			this.applyMutation((lines) => insertTableRow(lines, rows.length), { row: rows.length, col });
			return;
		}
		this.removeEmptyLastRowAndExit(row);
	}

	private removeEmptyLastRowAndExit(row: number): void {
		if (this.outer.state.readOnly) return;
		const isAtEnd = this.span.to >= this.outer.state.doc.length;
		const lines = this.rawMarkdown.split('\n');
		const nextLines = deleteTableRow(lines, row);
		if (!nextLines) return;
		this.closeCell(false);
		const insert = isAtEnd ? `${nextLines.join('\n')}\n` : nextLines.join('\n');
		const caret = isAtEnd ? this.span.from + insert.length : Math.min(this.span.from + insert.length + 1, this.outer.state.doc.length);
		this.outer.dispatch({
			changes: { from: this.span.from, to: this.span.to, insert },
			selection: { anchor: caret },
			userEvent: 'delete',
			scrollIntoView: true,
		});
		this.outer.focus();
	}

	private handleArrow(direction: 'up' | 'down'): void {
		if (!this.openPos || !this.table) return;
		const { row, col } = this.openPos;
		if (direction === 'up') {
			if (row > 0) this.openCell(row - 1, col, true);
			else this.exitOuter('before');
		} else {
			if (row + 1 < this.table.rows.length) this.openCell(row + 1, col, true);
			else this.exitOuter('after');
		}
	}

	private handleBackspaceStart(): boolean {
		if (!this.openPos || !this.table) return false;
		const { row, col } = this.openPos;
		if (row < 1 || col !== 0 || !isTableRowEmpty(this.table, row)) return false;
		const targetCol = this.table.colCount - 1;
		return this.applyMutation((lines) => deleteTableRow(lines, row), { row: row - 1, col: targetCol });
	}

	private handleEscape(): void {
		if (this.view.textEditor?.el.contains(this.wrap)) {
			this.closeCell(false);
			this.scroll.focus();
			return;
		}
		this.closeCell(false);
		const target = this.view.card?.el ?? this.view.contentEl;
		visitCloseByEditor.get(this.outer)?.(target);
		this.isTransitioning = true;
		try {
			target.focus?.();
		} finally {
			this.isTransitioning = false;
		}
	}

	private exitOuter(side: 'before' | 'after'): void {
		if (side === 'before' && this.span.from === 0) return;
		if (side === 'after' && this.span.to >= this.outer.state.doc.length) return;
		const target = side === 'before' ? this.span.from - 1 : this.span.to + 1;
		this.closeCell(false);
		this.outer.dispatch({ selection: { anchor: target }, scrollIntoView: true });
		this.outer.focus();
	}

	private cellDisplay(row: number, col: number): string {
		return this.table?.rows[row]?.cells[col]?.display ?? '';
	}

	private cellElement(row: number, col: number): HTMLElement | null {
		return this.tableEl.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`);
	}

	private renderAll(): void {
		this.clearAllCellComponents();
		this.tableEl.empty();
		this.appendTableSections();
	}

	private appendTableSections(): { thead: HTMLElement; tbody: HTMLElement } | null {
		const table = this.table;
		if (!table) return null;
		const thead = this.tableEl.createEl('thead');
		const headerTr = thead.createEl('tr', { attr: { 'data-row': '0' } });
		for (let c = 0; c < table.colCount; c++) {
			const th = headerTr.createEl('th', {
				cls: NOTES_TABLE_CELL_CLASS,
				attr: { scope: 'col', 'data-row': '0', 'data-col': String(c), 'data-align': alignAttr(table.alignments[c]) },
			});
			this.renderCell(th, this.cellDisplay(0, c));
		}
		const tbody = this.tableEl.createEl('tbody');
		for (let r = 1; r < table.rows.length; r++) {
			const tr = tbody.createEl('tr', { attr: { 'data-row': String(r) } });
			for (let c = 0; c < table.colCount; c++) {
				const td = tr.createEl('td', {
					cls: NOTES_TABLE_CELL_CLASS,
					attr: { 'data-row': String(r), 'data-col': String(c), 'data-align': alignAttr(table.alignments[c]) },
				});
				this.renderCell(td, this.cellDisplay(r, c));
			}
		}
		return { thead, tbody };
	}

	private rebuildKeepingOpen(): void {
		const open = this.openPos ? { ...this.openPos } : null;
		if (!open) {
			this.renderAll();
			return;
		}
		this.isTransitioning = true;
		try {
			const oldSections = Array.from(this.tableEl.children);
			const oldComponents = Array.from(this.cellComponents.entries());
			this.cellComponents.clear();
			const next = this.appendTableSections();
			if (next && this.table && open.row < this.table.rows.length && open.col < this.table.colCount) {
				const root = open.row === 0 ? next.thead : next.tbody;
				const cellEl = root.querySelector<HTMLElement>(`[data-row="${open.row}"][data-col="${open.col}"]`);
				if (cellEl) {
					this.clearCellRender(cellEl);
					cellEl.addClass(NOTES_TABLE_CELL_OPEN_CLASS);
					this.cellEditor.mount(cellEl, this.cellDisplay(open.row, open.col), this.outer.state.readOnly, true);
				}
			}
			for (const [, comp] of oldComponents) this.view.removeChild(comp);
			for (const el of oldSections) el.remove();
		} finally {
			this.isTransitioning = false;
		}
	}

	private patchCells(prev: ParsedTable, next: ParsedTable): void {
		for (let r = 0; r < next.rows.length; r++) {
			for (let c = 0; c < next.colCount; c++) {
				const el = this.cellElement(r, c);
				if (!el) continue;
				const align = alignAttr(next.alignments[c]);
				if (el.getAttr('data-align') !== align) el.setAttr('data-align', align);
				const nextText = next.rows[r]?.cells[c]?.display ?? '';
				if (this.openPos?.row === r && this.openPos.col === c) {
					this.cellEditor.syncFromOuter(nextText);
				} else if ((prev.rows[r]?.cells[c]?.display ?? '') !== nextText) {
					this.renderCell(el, nextText);
				}
			}
		}
	}

	private renderCell(cellEl: HTMLElement, text: string): void {
		this.clearCellRender(cellEl);
		const inner = cellEl.createDiv({ cls: 'princelists-table-cell-content' });
		if (text === '') {
			if (this.wrap.isConnected) this.view.markdownRendered?.(this.wrap);
			return;
		}
		const comp = renderInline(this.view, this.sourcePath, inner, text);
		if (comp) this.cellComponents.set(cellEl, comp);
		else if (this.wrap.isConnected) this.view.markdownRendered?.(this.wrap);
	}

	private clearCellRender(cellEl: HTMLElement): void {
		const comp = this.cellComponents.get(cellEl);
		if (comp) {
			this.view.removeChild(comp);
			this.cellComponents.delete(cellEl);
		}
		cellEl.querySelector('.princelists-table-cell-content')?.remove();
	}

	private clearAllCellComponents(): void {
		for (const comp of this.cellComponents.values()) this.view.removeChild(comp);
		this.cellComponents.clear();
	}
}

function alignAttr(align: TableAlign | undefined): string {
	return align ?? 'none';
}

function isObsidianModal(el: HTMLElement): boolean {
	return el.closest('.modal-container, .prompt, .menu') !== null;
}
