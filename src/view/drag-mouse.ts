import type { ShownRow } from '../core/drop';
import type { TrackedLine } from '../core/editing';
import { targetOf } from './dom';
import { carry, COUNT_ATTR, liftInPlace, type RowDragHost } from './drag-host';
import { GALLERY_TILE_CLASS } from './gallery-tile';
import { aimCarried, markDrop, shownRows, type RowDrop } from './move';
import { isInNestedBlock, ownClosest } from './own-rows';
import { forgetDrawn, HEADING_CLASS, ITEM_CLASS, LINE_ATTR, lineOf, ROWS_DRAG, TEXT_CLASS } from './render-list';

// Each row's drag carries a type of its own, this one with a random token added. Other drags, such as
// a file's or a row's from another vault window, which has its own `current`, are left alone.
const DRAG_TYPE = 'application/x-princelists-item';

interface MouseDrag {
	host: RowDragHost;
	type: string;
	/** The dragged item's title line, heading's line or text's first, as the drawn rows number it; null once it can't drop. */
	row: TrackedLine;
	rowEl: HTMLElement;
	/** The other selected rows a dragged selection carries, as `row` is tracked, empty for one; null for a row that isn't selected. */
	others: TrackedLine[] | null;
	kind: ShownRow['kind'];
	drop: RowDrop | null;
	/** The row, heading or text that shows the drop line. */
	marked: HTMLElement | null;
	/** The lift's timer, until it fires. */
	liftTimer: number | null;
}

// The row's drag in progress, in whichever list pane of this window it started. A redraw during a
// drag detaches the row it started on, and its dragend then never comes. The next drag start in any
// list pane ends it.
let current: MouseDrag | null = null;

// Dragging rows, headings and texts with the mouse, on desktop only (spec, "Dragging"). The host's rowsEl takes
// one listener per drag event. Each acts only on a drag that started in it.
export function enableMouseDrag(host: RowDragHost): void {
	if (!ROWS_DRAG) return;
	const { component, rowsEl } = host;
	const ownDrag = (evt: DragEvent) =>
		current?.host === host && evt.dataTransfer?.types.includes(current.type) ? current : null;
	// A press anywhere on a text drags it (text design, "At a glance"), so a link or picture in it stops
	// being draggable before the drag can start, and the drag starts from the text. One in a row's
	// title drags as itself. Set at the press, since embeds render after the text is drawn.
	component.registerDomEvent(rowsEl, 'pointerdown', (evt) => {
		const target = targetOf(evt);
		const text = target && ownClosest(rowsEl, target, `.${TEXT_CLASS}`);
		const own = text && target.closest<HTMLElement>('a, img');
		if (own && text.contains(own)) own.draggable = false;
	});
	component.registerDomEvent(rowsEl, 'dragstart', (evt) => {
		// A list block in the notes drags its own rows, and its drag mustn't end here.
		const target = targetOf(evt);
		if (target && isInNestedBlock(rowsEl, target)) return;
		endDrag();
		current = startDrag(host, evt);
	});
	component.registerDomEvent(rowsEl, 'dragover', (evt) => {
		const drag = ownDrag(evt);
		if (drag) dragOver(drag, evt);
	});
	// Fired on leaving the list, and where the pointer is when the drag is canceled.
	component.registerDomEvent(rowsEl, 'dragleave', (evt) => {
		if (current?.host === host && !rowsEl.contains(evt.relatedTarget as Node | null)) showDrop(current, null);
	});
	component.registerDomEvent(rowsEl, 'drop', (evt) => {
		const drag = ownDrag(evt);
		if (!drag) return;
		evt.preventDefault();
		aim(drag, evt);
		const { drop } = drag;
		const line = drag.row.line;
		endDrag();
		if (drop && line !== null) host.drop(line, drop);
	});
	component.registerDomEvent(rowsEl, 'dragend', () => {
		if (current?.host === host) endDrag();
	});
	component.register(() => {
		if (current?.host === host) endDrag();
	});
}

function endDrag(): void {
	if (!current) return;
	if (current.liftTimer !== null) window.clearTimeout(current.liftTimer);
	current.host.untrack(current.row);
	for (const other of current.others ?? []) current.host.untrack(other);
	current.rowEl.removeAttribute(COUNT_ATTR);
	showDrop(current, null);
	current = null;
}

// Only a row, heading or text itself starts a drag: a link or picture in it drags as itself. Starting
// one closes the card the way a click elsewhere does.
function startDrag(host: RowDragHost, evt: DragEvent): MouseDrag | null {
	const row = targetOf(evt);
	const kind = row?.hasClass(ITEM_CLASS) ? 'item' : row?.hasClass(TEXT_CLASS) ? 'text' : host.dragsHeadings && row?.hasClass(HEADING_CLASS) ? 'heading' : null;
	const line = row && kind ? lineOf(row) : null;
	if (!row || !kind || line === null || !evt.dataTransfer) return null;
	const type = `${DRAG_TYPE}-${Math.random().toString(36).slice(2)}`;
	evt.dataTransfer.setData(type, '');
	evt.dataTransfer.effectAllowed = 'move';
	// During dragstart, so the image the browser takes of the row as it returns shows the count too.
	const others = carry(host, line, row);
	const drag: MouseDrag = { host, type, row: host.track(line), rowEl: row, others, kind, drop: null, marked: null, liftTimer: null };
	// After dragstart returns: Chromium cancels the drag if the row has moved from under the press (spec,
	// "Dragging"), as closing the card or ending the selection, which shrinks the room below the last row, can do.
	drag.liftTimer = window.setTimeout(() => {
		drag.liftTimer = null;
		liftInPlace(host.liftScrollEl, row, () => {
			host.beforeLift();
			if (!others) host.endSelection();
		});
		// Not before the lift, whose own redraw keeps the row; a later redraw detaches it, as touch's does.
		forgetDrawn(row);
	});
	return drag;
}

function dragOver(drag: MouseDrag, evt: DragEvent): void {
	// The row went during the drag, so it can't be dropped.
	if (drag.row.line === null) {
		showDrop(drag, null);
		return;
	}
	evt.preventDefault();
	if (evt.dataTransfer) evt.dataTransfer.dropEffect = 'move';
	aim(drag, evt);
}

// The drop for the row or heading under the pointer. Between rows, such as over a heading's margin,
// the drop line stays where it was.
function aim(drag: MouseDrag, evt: DragEvent): void {
	const dragged = drag.row.line;
	const target = targetOf(evt);
	const over = target && ownClosest(drag.host.rowsEl, target, `[${LINE_ATTR}]`);
	const line = over ? lineOf(over) : null;
	if (dragged === null || !over || line === null) return;
	const rect = over.getBoundingClientRect();
	const below = over.hasClass(GALLERY_TILE_CLASS) ? evt.clientX > rect.left + rect.width / 2 : evt.clientY > rect.top + rect.height / 2;
	const at = { line, below };
	showDrop(drag, aimCarried(shownRows(drag.host.rowsEl), { line: dragged, kind: drag.kind }, drag.others, at));
}

function showDrop(drag: MouseDrag, drop: RowDrop | null): void {
	drag.marked = markDrop(drag.host.rowsEl, drag.marked, drop);
	drag.drop = drop;
}
