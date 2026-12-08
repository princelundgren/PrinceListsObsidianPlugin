import { Platform } from 'obsidian';
import { newHeadingDropAt, newItemDropAt, newTextDropAt, type NewHeadingDrop, type NewItemDrop, type ShownRow, type TextDrop } from '../core/drop';
import { isListText } from '../obsidian/marker';
import { addItem } from './add-button';
import { closeCard } from './card';
import { targetOf } from './dom';
import { enableTouchDragMenu } from './drag-add-menu-touch';
import type { RowDragHost } from './drag-host';
import { GALLERY_TILE_CLASS } from './gallery-tile';
import { addHeading } from './heading-field';
import type { PrinceListView } from './list-view';
import { markDropLine, shownRows } from './move';
import { ownClosest } from './own-rows';
import { LINE_ATTR, lineOf, ROWS_DRAG } from './render-list';
import { openNewText } from './text-editor';

export type DraggableAddKind = 'item' | 'text' | 'heading';

export const ADD_KIND_ATTR = 'data-add-kind';
const DRAG_TYPE = 'application/x-princelists-add-menu';
const MOUSE_DRAGGING_CLASS = 'princelists-add-menu-mouse-dragging';

export type AddDrop =
	| { kind: 'item'; drop: NewItemDrop }
	| { kind: 'text'; drop: TextDrop }
	| { kind: 'heading'; drop: NewHeadingDrop };

interface Aim {
	drop: AddDrop | null;
	marked: HTMLElement | null;
}

/** Drag hooks returned to `buildAddMenu` so clicks after a drag are swallowed and `close()` cancels active drags. */
export interface AddMenuDrag {
	swallowsClick: () => boolean;
	cancel: () => void;
}

/**
 * Lets speed-dial pills (New item, New text, New heading) be dragged onto the list to insert
 * where dropped, with HTML5 drag on desktop and immediate touch drag on mobile.
 */
export function enableAddMenuDrag(
	view: PrinceListView,
	menuEl: HTMLElement,
	edgeScroll: RowDragHost['edgeScroll'],
	closeMenu: () => void,
): AddMenuDrag {
	const cancelMouse = ROWS_DRAG ? enableMouse(view, menuEl, closeMenu) : () => undefined;
	if (!Platform.isMobile) return { swallowsClick: () => false, cancel: cancelMouse };
	const touch = enableTouchDragMenu(view, menuEl, edgeScroll, closeMenu);
	return {
		swallowsClick: touch.swallowsClick,
		cancel: () => {
			cancelMouse();
			touch.cancel();
		},
	};
}

export function kindOf(el: HTMLElement | null): DraggableAddKind | null {
	const value = el?.getAttribute(ADD_KIND_ATTR);
	return value === 'item' || value === 'text' || value === 'heading' ? value : null;
}

export function aimFor(kind: DraggableAddKind, shown: readonly ShownRow[], over: { line: number; below: boolean } | null): AddDrop | null {
	if (kind === 'item') {
		const drop = newItemDropAt(shown, over);
		return drop ? { kind, drop } : null;
	}
	if (kind === 'text') {
		const drop = newTextDropAt(shown, over);
		return drop ? { kind, drop } : null;
	}
	const drop = newHeadingDropAt(shown, over);
	return drop ? { kind, drop } : null;
}

export function showAim(rowsEl: HTMLElement, aim: Aim, aimed: AddDrop | null): void {
	const target = aimed && aimed.drop.line !== null ? { line: aimed.drop.line, above: aimed.drop.above } : null;
	aim.marked = markDropLine(rowsEl, aim.marked, target);
	aim.drop = aimed;
}

export function applyDrop(view: PrinceListView, aimed: AddDrop): void {
	if (!isListText(view.text)) return;
	if (aimed.kind === 'item') {
		addItem(view, aimed.drop.place);
	} else if (aimed.kind === 'text') {
		openNewText(view, aimed.drop.place);
	} else {
		closeCard(view);
		addHeading(view, aimed.drop.place);
	}
}

function enableMouse(view: PrinceListView, menuEl: HTMLElement, closeMenu: () => void): () => void {
	const rowsEl = view.listScrollEl;
	let drag: (Aim & { kind: DraggableAddKind; type: string }) | null = null;
	let hideTimer: number | null = null;
	const ownDrag = (evt: DragEvent) => (drag && evt.dataTransfer?.types.includes(drag.type) ? drag : null);

	const clearDrag = (): boolean => {
		const wasDragging = drag !== null;
		if (drag) showAim(rowsEl, drag, null);
		if (hideTimer !== null) window.clearTimeout(hideTimer);
		hideTimer = null;
		menuEl.removeClass(MOUSE_DRAGGING_CLASS);
		drag = null;
		return wasDragging;
	};

	const endDrag = (): void => {
		if (clearDrag()) closeMenu();
	};

	const aim = (current: Aim & { kind: DraggableAddKind }, evt: DragEvent): void => {
		const target = targetOf(evt);
		const over = target && ownClosest(rowsEl, target, `[${LINE_ATTR}]`);
		const line = over ? lineOf(over) : null;
		const shown = shownRows(rowsEl);
		if (shown.length > 0 && (!over || line === null)) {
			if (target?.closest('.princelists-gallery .princelists-items')) return;
			showAim(rowsEl, current, null);
			return;
		}
		const box = over?.getBoundingClientRect();
		const below = box
			? over?.hasClass(GALLERY_TILE_CLASS)
				? evt.clientX > box.left + box.width / 2
				: evt.clientY > box.top + box.height / 2
			: false;
		const at = box && line !== null ? { line, below } : null;
		showAim(rowsEl, current, aimFor(current.kind, shown, at));
	};

	view.registerDomEvent(menuEl, 'dragstart', (evt) => {
		const pill = targetOf(evt)?.closest<HTMLElement>(`[${ADD_KIND_ATTR}]`) ?? null;
		const kind = kindOf(pill);
		if (!kind || !evt.dataTransfer) return;
		drag = { kind, type: `${DRAG_TYPE}-${Math.random().toString(36).slice(2)}`, drop: null, marked: null };
		evt.dataTransfer.setData(drag.type, '');
		evt.dataTransfer.effectAllowed = 'move';
		// Hide with visibility (not display: none) after dragstart so Chromium still fires dragend.
		hideTimer = window.setTimeout(() => {
			hideTimer = null;
			menuEl.addClass(MOUSE_DRAGGING_CLASS);
		});
		closeCard(view);
	});

	view.registerDomEvent(rowsEl, 'dragover', (evt) => {
		const current = ownDrag(evt);
		if (!current) return;
		aim(current, evt);
		if (!current.drop) return;
		evt.preventDefault();
		if (evt.dataTransfer) evt.dataTransfer.dropEffect = 'move';
	});

	view.registerDomEvent(rowsEl, 'dragleave', (evt) => {
		if (drag && !rowsEl.contains(evt.relatedTarget as Node | null)) showAim(rowsEl, drag, null);
	});

	view.registerDomEvent(rowsEl, 'drop', (evt) => {
		const current = ownDrag(evt);
		if (!current) return;
		evt.preventDefault();
		aim(current, evt);
		const dropped = current.drop;
		endDrag();
		if (dropped) applyDrop(view, dropped);
	});

	view.registerDomEvent(menuEl, 'dragend', endDrag);
	view.register(clearDrag);
	return clearDrag;
}
