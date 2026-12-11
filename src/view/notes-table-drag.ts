import { moveTableColumn, moveTableRow } from '../core/table';
import { registerTableDecorator, type TableControllerHost } from './notes-table';
import {
	TABLE_COL_HANDLE_CLASS,
	TABLE_HANDLE_ACTIVE_CLASS,
	TABLE_HANDLE_CLASS,
	TABLE_HEADER_HANDLE_CLASS,
	TABLE_ROW_HANDLE_CLASS,
} from './notes-table-menu';
import { onElementWindow } from './window-return';

export const TABLE_DRAGGING_CLASS = 'is-dragging';
export const TABLE_DROP_LINE_CLASS = 'princelists-table-drop-line';

const DRAG_THRESHOLD_PX = 6;

interface DragSession {
	kind: 'row' | 'col';
	fromIndex: number;
	targetIndex: number;
	pointerId: number;
	handle: HTMLElement;
	startX: number;
	startY: number;
	active: boolean;
}

let registered = false;

export function registerTableDrag(): void {
	if (registered) return;
	registered = true;
	registerTableDecorator(attachTableDrag);
}

export function attachTableDrag(host: TableControllerHost): { refresh: () => void; destroy: () => void } {
	let session: DragSession | null = null;
	let dropLine: HTMLElement | null = null;
	let escapedHandle: HTMLElement | null = null;

	const clearVisuals = (handle: HTMLElement) => {
		dropLine?.remove();
		dropLine = null;
		for (const el of Array.from(host.tableEl.querySelectorAll(`.${TABLE_DRAGGING_CLASS}`))) {
			el.removeClass(TABLE_DRAGGING_CLASS);
		}
		handle.removeClass(TABLE_HANDLE_ACTIVE_CLASS);
	};

	const cancel = (deferClearDragged = true) => {
		if (!session) return;
		const { handle, pointerId, active } = session;
		session = null;
		if (active) {
			clearVisuals(handle);
			if (deferClearDragged) {
				host.outer.dom.win.setTimeout(() => {
					delete handle.dataset.dragged;
				}, 0);
			} else {
				escapedHandle = handle;
			}
		}
		try {
			if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
		} catch {
			// jsdom or detached handle
		}
	};

	const highlightSource = (kind: 'row' | 'col', index: number) => {
		if (kind === 'row') {
			host.tableEl.querySelector(`tr[data-row="${index}"]`)?.addClass(TABLE_DRAGGING_CLASS);
		} else {
			for (const cell of Array.from(host.tableEl.querySelectorAll(`th[data-col="${index}"], td[data-col="${index}"]`))) {
				cell.addClass(TABLE_DRAGGING_CLASS);
			}
		}
	};

	const updateDropIndicator = (kind: 'row' | 'col', targetIndex: number, fromIndex: number) => {
		if (!dropLine) {
			dropLine = host.scroll.createDiv({ cls: [TABLE_DROP_LINE_CLASS, kind === 'row' ? 'is-row' : 'is-col'] });
		}
		const scrollRect = host.scroll.getBoundingClientRect();
		const tableRect = host.tableEl.getBoundingClientRect();
		if (kind === 'row') {
			const targetTr = host.tableEl.querySelector<HTMLElement>(`tr[data-row="${targetIndex}"]`);
			if (!targetTr) return;
			const rect = targetTr.getBoundingClientRect();
			const y = (targetIndex > fromIndex ? rect.bottom : rect.top) - scrollRect.top + host.scroll.scrollTop;
			dropLine.setCssProps({
				top: `${y}px`,
				left: `${tableRect.left - scrollRect.left + host.scroll.scrollLeft}px`,
				width: `${tableRect.width}px`,
			});
		} else {
			const targetTh = host.tableEl.querySelector<HTMLElement>(`thead th[data-col="${targetIndex}"]`);
			if (!targetTh) return;
			const rect = targetTh.getBoundingClientRect();
			const x = (targetIndex > fromIndex ? rect.right : rect.left) - scrollRect.left + host.scroll.scrollLeft;
			dropLine.setCssProps({
				left: `${x}px`,
				top: `${tableRect.top - scrollRect.top + host.scroll.scrollTop}px`,
				height: `${tableRect.height}px`,
			});
		}
	};

	const computeTarget = (kind: 'row' | 'col', clientX: number, clientY: number): number | null => {
		const table = host.currentTable();
		if (!table) return null;
		if (kind === 'row') {
			const bodyRows = Array.from(host.tableEl.querySelectorAll<HTMLElement>('tbody tr[data-row]'));
			if (bodyRows.length === 0) return null;
			let best = 1;
			let bestDist = Infinity;
			for (const tr of bodyRows) {
				const idx = Number(tr.dataset.row);
				const rect = tr.getBoundingClientRect();
				const dist = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
				if (dist < bestDist) {
					bestDist = dist;
					best = idx;
				}
			}
			return best;
		}
		const headers = Array.from(host.tableEl.querySelectorAll<HTMLElement>('thead th[data-col]'));
		if (headers.length === 0) return null;
		let best = 0;
		let bestDist = Infinity;
		for (const th of headers) {
			const idx = Number(th.dataset.col);
			const rect = th.getBoundingClientRect();
			const dist = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
			if (dist < bestDist) {
				bestDist = dist;
				best = idx;
			}
		}
		return best;
	};

	host.component.registerDomEvent(host.tableEl, 'pointerdown', (evt) => {
		if (session?.active || evt.button !== 0 || host.outer.state.readOnly || host.view.shownMenu !== null) return;
		if (escapedHandle) {
			delete escapedHandle.dataset.dragged;
			escapedHandle = null;
		}
		const target = evt.targetNode;
		const handle = target?.instanceOf(Element) ? target.closest<HTMLElement>(`.${TABLE_HANDLE_CLASS}`) : null;
		if (!handle || handle.hasClass(TABLE_HEADER_HANDLE_CLASS)) return;
		delete handle.dataset.dragged;
		const isRow = handle.hasClass(TABLE_ROW_HANDLE_CLASS);
		const isCol = handle.hasClass(TABLE_COL_HANDLE_CLASS);
		if (!isRow && !isCol) return;
		const index = Number(isRow ? handle.dataset.row : handle.dataset.col);
		if (Number.isNaN(index) || (isRow && index < 1)) return;
		session = {
			kind: isRow ? 'row' : 'col',
			fromIndex: index,
			targetIndex: index,
			pointerId: evt.pointerId,
			handle,
			startX: evt.clientX,
			startY: evt.clientY,
			active: false,
		};
	});

	onElementWindow(host.component, host.wrap, (win) => {
		host.component.registerDomEvent(win.document, 'pointermove', (evt) => {
			if (host.wrap.win !== win || !session || evt.pointerId !== session.pointerId) return;
			if (host.view.shownMenu !== null) {
				cancel();
				return;
			}
			if (!session.active) {
				if (Math.hypot(evt.clientX - session.startX, evt.clientY - session.startY) <= DRAG_THRESHOLD_PX) return;
				session.active = true;
				session.handle.dataset.dragged = '1';
				session.handle.addClass(TABLE_HANDLE_ACTIVE_CLASS);
				try {
					session.handle.setPointerCapture?.(evt.pointerId);
				} catch {
					// jsdom fallback
				}
				host.closeCell(false);
				highlightSource(session.kind, session.fromIndex);
			}
			evt.preventDefault();
			const target = computeTarget(session.kind, evt.clientX, evt.clientY);
			if (target !== null) {
				session.targetIndex = target;
				updateDropIndicator(session.kind, target, session.fromIndex);
			}
		});

		host.component.registerDomEvent(win.document, 'pointerup', (evt) => {
			if (host.wrap.win !== win) return;
			if (escapedHandle) {
				const stale = escapedHandle;
				escapedHandle = null;
				host.outer.dom.win.setTimeout(() => {
					delete stale.dataset.dragged;
				}, 0);
			}
			if (!session || evt.pointerId !== session.pointerId) return;
			const finished = session;
			cancel();
			if (!finished.active || finished.targetIndex === finished.fromIndex) return;
			if (finished.kind === 'row') {
				host.applyMutation((lines) => moveTableRow(lines, finished.fromIndex, finished.targetIndex));
			} else {
				host.applyMutation((lines) => moveTableColumn(lines, finished.fromIndex, finished.targetIndex));
			}
		});

		host.component.registerDomEvent(win.document, 'pointercancel', (evt) => {
			if (host.wrap.win !== win) return;
			if (escapedHandle) {
				delete escapedHandle.dataset.dragged;
				escapedHandle = null;
			}
			if (session && evt.pointerId === session.pointerId) cancel();
		});

		host.component.registerDomEvent(
			win.document,
			'keydown',
			(evt) => {
				if (host.wrap.win === win && evt.key === 'Escape' && session?.active) {
					evt.preventDefault();
					evt.stopPropagation();
					cancel(false);
				}
			},
			true,
		);
	});

	return {
		refresh: () => undefined,
		destroy: () => cancel(),
	};
}
