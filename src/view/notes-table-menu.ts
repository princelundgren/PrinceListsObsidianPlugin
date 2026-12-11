import { Menu, setIcon } from 'obsidian';
import {
	deleteTableColumn,
	deleteTableRow,
	duplicateTableColumn,
	duplicateTableRow,
	insertTableColumn,
	insertTableRow,
	moveTableColumn,
	moveTableRow,
	setTableAlignment,
	sortTableByColumn,
	type ParsedTable,
	type TableAlign,
} from '../core/table';
import { onMenuHide } from './menu-anchor';
import { showViewMenu } from './menu-press';
import { registerTableDecorator, type TableControllerHost } from './notes-table';
import { onElementWindow } from './window-return';

export const TABLE_ADD_COL_CLASS = 'princelists-table-add-col';
export const TABLE_ADD_ROW_CLASS = 'princelists-table-add-row';
export const TABLE_HANDLE_CLASS = 'princelists-table-handle';
export const TABLE_COL_HANDLE_CLASS = 'princelists-table-col-handle';
export const TABLE_ROW_HANDLE_CLASS = 'princelists-table-row-handle';
export const TABLE_HEADER_HANDLE_CLASS = 'is-header-handle';
export const TABLE_HIGHLIGHT_CLASS = 'is-highlighted';
export const TABLE_HANDLE_ACTIVE_CLASS = 'is-active';

const HOLD_MS = 350;
const MOVE_CANCEL_PX = 6;

let registered = false;

export function registerTableMenus(): void {
	if (registered) return;
	registered = true;
	registerTableDecorator(attachTableControls);
}

export function attachTableControls(host: TableControllerHost): { refresh: (table: ParsedTable) => void; destroy: () => void } {
	const addCol = host.grid.createEl('button', {
		cls: TABLE_ADD_COL_CLASS,
		attr: { type: 'button', 'aria-label': 'Add column', tabindex: '-1' },
	});
	setIcon(addCol, 'plus');

	const addRow = host.grid.createEl('button', {
		cls: TABLE_ADD_ROW_CLASS,
		attr: { type: 'button', 'aria-label': 'Add row', tabindex: '-1' },
	});
	setIcon(addRow, 'plus');

	let holdTimer: number | null = null;
	let holdOrigin: { x: number; y: number } | null = null;
	let swallowClick = false;
	let clearPressHighlight: (() => void) | null = null;

	const releasePressHighlight = () => {
		clearPressHighlight?.();
		clearPressHighlight = null;
	};

	const clearHold = () => {
		if (holdTimer !== null) {
			host.outer.dom.win.clearTimeout(holdTimer);
			holdTimer = null;
		}
		holdOrigin = null;
	};

	const onAddCol = (evt: MouseEvent) => {
		evt.preventDefault();
		evt.stopPropagation();
		const table = host.currentTable();
		if (!table || host.outer.state.readOnly) return;
		const nextCol = table.colCount;
		host.closeCell(false);
		host.applyMutation((lines) => insertTableColumn(lines, nextCol), { row: 0, col: nextCol });
	};

	const onAddRow = (evt: MouseEvent) => {
		evt.preventDefault();
		evt.stopPropagation();
		const table = host.currentTable();
		if (!table || host.outer.state.readOnly) return;
		const nextRow = table.rows.length;
		host.closeCell(false);
		host.applyMutation((lines) => insertTableRow(lines, nextRow), { row: nextRow, col: 0 });
	};

	const preventBlur = (evt: MouseEvent) => {
		if (evt.button === 0) evt.preventDefault();
	};

	host.component.registerDomEvent(addCol, 'mousedown', preventBlur);
	host.component.registerDomEvent(addRow, 'mousedown', preventBlur);
	host.component.registerDomEvent(addCol, 'click', onAddCol);
	host.component.registerDomEvent(addRow, 'click', onAddRow);

	host.component.registerDomEvent(host.tableEl, 'mousedown', (evt) => {
		const target = evt.targetNode;
		const handle = target?.instanceOf(Element) ? target.closest<HTMLElement>(`.${TABLE_HANDLE_CLASS}`) : null;
		if (handle && evt.button === 0) evt.preventDefault();
	});

	host.component.registerDomEvent(host.tableEl, 'pointerdown', (evt) => {
		swallowClick = false;
		const target = evt.targetNode;
		const handle = target?.instanceOf(Element) ? target.closest<HTMLElement>(`.${TABLE_HANDLE_CLASS}`) : null;
		if (!handle) return;
		delete handle.dataset.dragged;
		if (evt.button === 0 && !host.outer.state.readOnly) {
			releasePressHighlight();
			clearPressHighlight = highlightTableAxis(host.tableEl, handle);
		}
		if (evt.pointerType !== 'touch') return;
		clearHold();
		holdOrigin = { x: evt.clientX, y: evt.clientY };
		holdTimer = host.outer.dom.win.setTimeout(() => {
			holdTimer = null;
			if (!handle.isConnected || handle.dataset.dragged === '1') return;
			swallowClick = true;
			releasePressHighlight();
			openHandleMenu(host, handle);
		}, HOLD_MS);
	});

	onElementWindow(host.component, host.wrap, (win) => {
		host.component.registerDomEvent(win.document, 'pointermove', (evt) => {
			if (host.wrap.win !== win || !holdOrigin) return;
			if (Math.hypot(evt.clientX - holdOrigin.x, evt.clientY - holdOrigin.y) > MOVE_CANCEL_PX) {
				clearHold();
			}
		});
		host.component.registerDomEvent(win.document, 'pointerup', () => {
			if (host.wrap.win !== win) return;
			clearHold();
			releasePressHighlight();
		});
		host.component.registerDomEvent(win.document, 'pointercancel', () => {
			if (host.wrap.win !== win) return;
			clearHold();
			releasePressHighlight();
		});
	});

	host.component.registerDomEvent(host.tableEl, 'click', (evt) => {
		const target = evt.targetNode;
		const handle = target?.instanceOf(Element) ? target.closest<HTMLElement>(`.${TABLE_HANDLE_CLASS}`) : null;
		if (!handle) return;
		evt.preventDefault();
		evt.stopPropagation();
		if (swallowClick || handle.dataset.dragged === '1') {
			swallowClick = false;
			delete handle.dataset.dragged;
			return;
		}
		openHandleMenu(host, handle);
	});

	host.component.registerDomEvent(host.tableEl, 'contextmenu', (evt) => {
		const target = evt.targetNode;
		const handle = target?.instanceOf(Element) ? target.closest<HTMLElement>(`.${TABLE_HANDLE_CLASS}`) : null;
		if (!handle) return;
		evt.preventDefault();
		evt.stopPropagation();
		clearHold();
		releasePressHighlight();
		if (swallowClick || handle.dataset.dragged === '1') return;
		openHandleMenu(host, handle);
	});

	const refresh = (table: ParsedTable) => {
		const disabled = host.outer.state.readOnly;
		addCol.disabled = disabled;
		addRow.disabled = disabled;

		const headerCells = Array.from(host.tableEl.querySelectorAll<HTMLElement>('thead th[data-col]'));
		for (const th of headerCells) {
			const col = Number(th.dataset.col);
			let handle = th.querySelector<HTMLButtonElement>(`.${TABLE_COL_HANDLE_CLASS}`);
			if (!handle) {
				handle = th.createEl('button', {
					cls: [TABLE_HANDLE_CLASS, TABLE_COL_HANDLE_CLASS],
					attr: { type: 'button', tabindex: '-1' },
				});
				setIcon(handle, 'grip-horizontal');
			}
			handle.dataset.col = String(col);
			handle.setAttr('aria-label', `Column ${col + 1} options`);
			handle.disabled = disabled;
		}

		const rows = Array.from(host.tableEl.querySelectorAll<HTMLElement>('tr[data-row]'));
		for (const tr of rows) {
			const row = Number(tr.dataset.row);
			const firstCell = tr.querySelector<HTMLElement>('[data-col="0"]');
			if (!firstCell) continue;
			let handle = firstCell.querySelector<HTMLButtonElement>(`.${TABLE_ROW_HANDLE_CLASS}`);
			if (!handle) {
				handle = firstCell.createEl('button', {
					cls: [TABLE_HANDLE_CLASS, TABLE_ROW_HANDLE_CLASS],
					attr: { type: 'button', tabindex: '-1' },
				});
				setIcon(handle, 'grip-vertical');
			}
			handle.dataset.row = String(row);
			handle.setAttr('aria-label', `Row ${row + 1} options`);
			handle.toggleClass(TABLE_HEADER_HANDLE_CLASS, row === 0);
			handle.disabled = disabled;
		}
		void table;
	};

	return {
		refresh,
		destroy: () => {
			clearHold();
			releasePressHighlight();
			addCol.remove();
			addRow.remove();
		},
	};
}

export function highlightTableAxis(tableEl: HTMLTableElement, handle: HTMLElement): () => void {
	handle.addClass(TABLE_HANDLE_ACTIVE_CLASS);
	const marked: HTMLElement[] = [];
	if (handle.hasClass(TABLE_ROW_HANDLE_CLASS)) {
		const row = handle.dataset.row;
		const tr = row !== undefined ? tableEl.querySelector<HTMLElement>(`tr[data-row="${row}"]`) : null;
		if (tr) {
			tr.addClass(TABLE_HIGHLIGHT_CLASS);
			marked.push(tr);
		}
	} else if (handle.hasClass(TABLE_COL_HANDLE_CLASS)) {
		const col = handle.dataset.col;
		if (col !== undefined) {
			for (const cell of Array.from(tableEl.querySelectorAll<HTMLElement>(`th[data-col="${col}"], td[data-col="${col}"]`))) {
				cell.addClass(TABLE_HIGHLIGHT_CLASS);
				marked.push(cell);
			}
		}
	}
	return () => {
		handle.removeClass(TABLE_HANDLE_ACTIVE_CLASS);
		for (const el of marked) el.removeClass(TABLE_HIGHLIGHT_CLASS);
	};
}

function openHandleMenu(host: TableControllerHost, handle: HTMLElement): void {
	if (host.outer.state.readOnly) return;
	const table = host.currentTable();
	if (!table) return;
	const menu = new Menu();
	if (handle.hasClass(TABLE_ROW_HANDLE_CLASS)) {
		const row = Number(handle.dataset.row);
		if (Number.isNaN(row)) return;
		populateRowMenu(host, menu, table, row);
	} else if (handle.hasClass(TABLE_COL_HANDLE_CLASS)) {
		const col = Number(handle.dataset.col);
		if (Number.isNaN(col)) return;
		populateColMenu(host, menu, table, col);
	} else {
		return;
	}
	let clearMenuHighlight: (() => void) | null = null;
	onMenuHide(menu, () => {
		clearMenuHighlight?.();
		clearMenuHighlight = null;
	});
	const rect = handle.getBoundingClientRect();
	showViewMenu(host.view, menu, () => {
		menu.showAtPosition({ x: rect.left, y: rect.bottom }, handle.doc);
		clearMenuHighlight = highlightTableAxis(host.tableEl, handle);
	});
}

export function addTableCellMenuItems(menu: Menu, host: TableControllerHost, row: number, col: number, evt: MouseEvent): void {
	if (host.outer.state.readOnly) return;
	const table = host.currentTable();
	if (!table) return;
	const doc = host.outer.dom.doc;
	const pos = { x: evt.clientX, y: evt.clientY };

	const openSubmenu = (kind: 'row' | 'col') => {
		const current = host.currentTable();
		if (!current || host.outer.state.readOnly) return;
		if (kind === 'row' ? row >= current.rows.length : col >= current.colCount) return;
		const sub = new Menu();
		const handle =
			kind === 'row'
				? host.tableEl.querySelector<HTMLElement>(`.${TABLE_ROW_HANDLE_CLASS}[data-row="${row}"]`)
				: host.tableEl.querySelector<HTMLElement>(`.${TABLE_COL_HANDLE_CLASS}[data-col="${col}"]`);
		if (kind === 'row') populateRowMenu(host, sub, current, row);
		else populateColMenu(host, sub, current, col);
		let clearHighlight: (() => void) | null = null;
		onMenuHide(sub, () => {
			clearHighlight?.();
			clearHighlight = null;
		});
		showViewMenu(host.view, sub, () => {
			sub.showAtPosition(pos, doc);
			if (handle) clearHighlight = highlightTableAxis(host.tableEl, handle);
		});
	};

	menu.addItem((item) =>
		item
			.setTitle('Row…')
			.setIcon('table')
			.onClick(() => openSubmenu('row')),
	);
	menu.addItem((item) =>
		item
			.setTitle('Column…')
			.setIcon('table')
			.onClick(() => openSubmenu('col')),
	);
	menu.addSeparator();
	menu.addItem((item) =>
		item
			.setTitle('Sort by column A-Z')
			.setIcon('arrow-up-a-z')
			.setDisabled(table.rows.length <= 2)
			.onClick(() => {
				host.closeCell(false);
				host.applyMutation((lines) => sortTableByColumn(lines, col, 'asc'));
			}),
	);
	menu.addItem((item) =>
		item
			.setTitle('Sort by column Z-A')
			.setIcon('arrow-down-z-a')
			.setDisabled(table.rows.length <= 2)
			.onClick(() => {
				host.closeCell(false);
				host.applyMutation((lines) => sortTableByColumn(lines, col, 'desc'));
			}),
	);
}

function populateRowMenu(host: TableControllerHost, menu: Menu, table: ParsedTable, row: number): void {
	const runStructural = (mutate: (lines: readonly string[]) => string[] | null, nextOpen?: { row: number; col: number }) => {
		host.closeCell(false);
		host.applyMutation(mutate, nextOpen ?? null);
	};

	if (row === 0) {
		menu.addItem((item) =>
			item
				.setTitle('Insert row below')
				.setIcon('arrow-down-from-line')
				.onClick(() => runStructural((lines) => insertTableRow(lines, 1), { row: 1, col: 0 })),
		);
		menu.addItem((item) =>
			item
				.setTitle('Duplicate row')
				.setIcon('copy')
				.onClick(() => runStructural((lines) => duplicateTableRow(lines, 0), { row: 1, col: 0 })),
		);
		return;
	}

	menu.addItem((item) =>
		item
			.setTitle('Insert row above')
			.setIcon('arrow-up-from-line')
			.onClick(() => runStructural((lines) => insertTableRow(lines, row), { row, col: 0 })),
	);
	menu.addItem((item) =>
		item
			.setTitle('Insert row below')
			.setIcon('arrow-down-from-line')
			.onClick(() => runStructural((lines) => insertTableRow(lines, row + 1), { row: row + 1, col: 0 })),
	);
	menu.addItem((item) =>
		item
			.setTitle('Move row up')
			.setIcon('arrow-up')
			.setDisabled(row <= 1)
			.onClick(() => runStructural((lines) => moveTableRow(lines, row, row - 1))),
	);
	menu.addItem((item) =>
		item
			.setTitle('Move row down')
			.setIcon('arrow-down')
			.setDisabled(row >= table.rows.length - 1)
			.onClick(() => runStructural((lines) => moveTableRow(lines, row, row + 1))),
	);
	menu.addItem((item) =>
		item
			.setTitle('Duplicate row')
			.setIcon('copy')
			.onClick(() => runStructural((lines) => duplicateTableRow(lines, row), { row: row + 1, col: 0 })),
	);
	menu.addSeparator();
	menu.addItem((item) =>
		item
			.setTitle('Delete row')
			.setIcon('trash-2')
			.onClick(() => runStructural((lines) => deleteTableRow(lines, row))),
	);
}

function populateColMenu(host: TableControllerHost, menu: Menu, table: ParsedTable, col: number): void {
	const runStructural = (mutate: (lines: readonly string[]) => string[] | null, nextOpen?: { row: number; col: number }) => {
		host.closeCell(false);
		host.applyMutation(mutate, nextOpen ?? null);
	};

	menu.addItem((item) =>
		item
			.setTitle('Insert column left')
			.setIcon('arrow-left-from-line')
			.onClick(() => runStructural((lines) => insertTableColumn(lines, col), { row: 0, col })),
	);
	menu.addItem((item) =>
		item
			.setTitle('Insert column right')
			.setIcon('arrow-right-from-line')
			.onClick(() => runStructural((lines) => insertTableColumn(lines, col + 1), { row: 0, col: col + 1 })),
	);
	menu.addItem((item) =>
		item
			.setTitle('Move column left')
			.setIcon('arrow-left')
			.setDisabled(col <= 0)
			.onClick(() => runStructural((lines) => moveTableColumn(lines, col, col - 1))),
	);
	menu.addItem((item) =>
		item
			.setTitle('Move column right')
			.setIcon('arrow-right')
			.setDisabled(col >= table.colCount - 1)
			.onClick(() => runStructural((lines) => moveTableColumn(lines, col, col + 1))),
	);
	menu.addItem((item) =>
		item
			.setTitle('Duplicate column')
			.setIcon('copy')
			.onClick(() => runStructural((lines) => duplicateTableColumn(lines, col), { row: 0, col: col + 1 })),
	);
	menu.addSeparator();

	const currentAlign = table.alignments[col] ?? 'none';
	const alignments: readonly { align: TableAlign; title: string; icon: string }[] = [
		{ align: 'left', title: 'Align left', icon: 'align-left' },
		{ align: 'center', title: 'Align center', icon: 'align-center' },
		{ align: 'right', title: 'Align right', icon: 'align-right' },
	];
	for (const entry of alignments) {
		menu.addItem((item) =>
			item
				.setTitle(entry.title)
				.setIcon(entry.icon)
				.setChecked(currentAlign === entry.align)
				.onClick(() => {
					const next: TableAlign = currentAlign === entry.align ? 'none' : entry.align;
					host.applyMutation((lines) => setTableAlignment(lines, col, next));
				}),
		);
	}

	menu.addSeparator();
	menu.addItem((item) =>
		item
			.setTitle('Sort by column A-Z')
			.setIcon('arrow-up-a-z')
			.setDisabled(table.rows.length <= 2)
			.onClick(() => runStructural((lines) => sortTableByColumn(lines, col, 'asc'))),
	);
	menu.addItem((item) =>
		item
			.setTitle('Sort by column Z-A')
			.setIcon('arrow-down-z-a')
			.setDisabled(table.rows.length <= 2)
			.onClick(() => runStructural((lines) => sortTableByColumn(lines, col, 'desc'))),
	);
	menu.addSeparator();
	menu.addItem((item) =>
		item
			.setTitle('Delete column')
			.setIcon('trash-2')
			.setDisabled(table.colCount <= 1)
			.onClick(() => runStructural((lines) => deleteTableColumn(lines, col))),
	);
}
