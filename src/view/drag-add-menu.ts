import { Platform } from 'obsidian';
import { newHeadingDropAt, newItemDropAt, newTextDropAt, type NewHeadingDrop, type NewItemDrop, type ShownRow, type TextDrop } from '../core/drop';
import { edgeStep, MOVE_TOLERANCE_PX, overRow } from '../core/touch-drag';
import { isListText } from '../obsidian/marker';
import { addItem } from './add-button';
import { closeCard } from './card';
import { targetOf } from './dom';
import type { RowDragHost } from './drag-host';
import { addHeading } from './heading-field';
import type { PrinceListView } from './list-view';
import { markDrop, shownRows } from './move';
import { ownClosest, ownElements } from './own-rows';
import { LINE_ATTR, lineOf, ROWS_DRAG } from './render-list';
import { openNewText } from './text-editor';

export type DraggableAddKind = 'item' | 'text' | 'heading';

export const ADD_KIND_ATTR = 'data-add-kind';
const DRAG_TYPE = 'application/x-princelists-add-menu';
const LIFTED_CLASS = 'princelists-new-item-lifted';
const DRAGGING_MENU_CLASS = 'princelists-add-menu-dragging';
const MOUSE_DRAGGING_CLASS = 'princelists-add-menu-mouse-dragging';

type AddDrop =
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
	const touch = enableTouch(view, menuEl, edgeScroll, closeMenu);
	return {
		swallowsClick: touch.swallowsClick,
		cancel: () => {
			cancelMouse();
			touch.cancel();
		},
	};
}

function kindOf(el: HTMLElement | null): DraggableAddKind | null {
	const value = el?.getAttribute(ADD_KIND_ATTR);
	return value === 'item' || value === 'text' || value === 'heading' ? value : null;
}

function aimFor(kind: DraggableAddKind, shown: readonly ShownRow[], over: { line: number; below: boolean } | null): AddDrop | null {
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

function showAim(rowsEl: HTMLElement, aim: Aim, aimed: AddDrop | null): void {
	const marker = aimed && aimed.drop.line !== null ? { item: { place: 'first' as const, line: aimed.drop.line, above: aimed.drop.above } } : null;
	aim.marked = markDrop(rowsEl, aim.marked, marker);
	aim.drop = aimed;
}

function applyDrop(view: PrinceListView, aimed: AddDrop): void {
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
		if (shown.length > 0 && (!over || line === null)) return;
		const box = over?.getBoundingClientRect();
		const at = box && line !== null ? { line, below: evt.clientY > box.top + box.height / 2 } : null;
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

interface TouchPress extends Aim {
	kind: DraggableAddKind;
	pill: HTMLElement;
	pointerId: number;
	startX: number;
	startY: number;
	x: number;
	y: number;
	armed: boolean;
	leftEdge: boolean;
	frame: number | null;
}

function enableTouch(
	view: PrinceListView,
	menuEl: HTMLElement,
	edgeScroll: RowDragHost['edgeScroll'],
	closeMenu: () => void,
): AddMenuDrag {
	const rowsEl = view.listScrollEl;
	let press: TouchPress | null = null;
	let swallowClick = false;
	let swallowResetTimer: number | null = null;

	const clearSwallowReset = (): void => {
		if (swallowResetTimer === null) return;
		window.clearTimeout(swallowResetTimer);
		swallowResetTimer = null;
	};

	const endPress = (): void => {
		if (!press) return;
		if (press.frame !== null) window.cancelAnimationFrame(press.frame);
		showAim(rowsEl, press, null);
		press.pill.removeClass(LIFTED_CLASS);
		press.pill.setCssProps({ '--princelists-lift-x': '', '--princelists-lift-y': '' });
		menuEl.removeClass(DRAGGING_MENU_CLASS);
		press = null;
		if (swallowClick) {
			clearSwallowReset();
			swallowResetTimer = window.setTimeout(() => {
				swallowResetTimer = null;
				swallowClick = false;
			}, 0);
		}
	};

	const update = (current: TouchPress): void => {
		current.pill.setCssProps({ '--princelists-lift-x': `${current.x - current.startX}px`, '--princelists-lift-y': `${current.y - current.startY}px` });
		if (!current.armed) return;
		const list = rowsEl.getBoundingClientRect();
		const bottom = edgeScroll ? edgeScroll.visibleBottomEl.getBoundingClientRect().top : list.bottom;
		const inList = current.x >= list.left && current.x <= list.right && current.y >= list.top && current.y <= bottom;
		const boxes = ownElements(rowsEl, `[${LINE_ATTR}]`).map((el) => {
			const { top, bottom: end } = el.getBoundingClientRect();
			return { line: lineOf(el) as number, top, bottom: end };
		});
		showAim(rowsEl, current, inList ? aimFor(current.kind, shownRows(rowsEl), overRow(boxes, current.y)) : null);
	};

	const step = (current: TouchPress): number =>
		edgeScroll ? edgeStep(current.y, edgeScroll.scrollEl.getBoundingClientRect().top, edgeScroll.visibleBottomEl.getBoundingClientRect().top) : 0;

	const keepScrolling = (current: TouchPress): void => {
		if (step(current) === 0) current.leftEdge = true;
		if (!edgeScroll || !current.armed || !current.leftEdge || current.frame !== null || step(current) === 0) return;
		current.frame = window.requestAnimationFrame(() => {
			current.frame = null;
			if (press !== current) return;
			const before = edgeScroll.scrollEl.scrollTop;
			edgeScroll.scrollEl.scrollTop += step(current);
			update(current);
			if (edgeScroll.scrollEl.scrollTop !== before) keepScrolling(current);
		});
	};

	view.registerDomEvent(menuEl, 'pointerdown', (evt) => {
		swallowClick = false;
		if (evt.pointerType !== 'touch' || !evt.isPrimary) return;
		const pill = targetOf(evt)?.closest<HTMLElement>(`[${ADD_KIND_ATTR}]`) ?? null;
		const kind = kindOf(pill);
		if (!pill || !kind) return;
		endPress();
		pill.setPointerCapture(evt.pointerId);
		press = {
			kind,
			pill,
			pointerId: evt.pointerId,
			startX: evt.clientX,
			startY: evt.clientY,
			x: evt.clientX,
			y: evt.clientY,
			armed: false,
			leftEdge: false,
			frame: null,
			drop: null,
			marked: null,
		};
	});

	view.registerDomEvent(menuEl, 'pointermove', (evt) => {
		if (!press || press.pointerId !== evt.pointerId) return;
		press.x = evt.clientX;
		press.y = evt.clientY;
		if (!press.armed && Math.hypot(press.x - press.startX, press.y - press.startY) > MOVE_TOLERANCE_PX) {
			press.armed = true;
			swallowClick = true;
			press.pill.addClass(LIFTED_CLASS);
			menuEl.addClass(DRAGGING_MENU_CLASS);
		}
		update(press);
		keepScrolling(press);
	});

	view.registerDomEvent(menuEl, 'pointerup', (evt) => {
		if (!press || press.pointerId !== evt.pointerId) return;
		press.x = evt.clientX;
		press.y = evt.clientY;
		update(press);
		const armed = press.armed;
		const dropped = armed ? press.drop : null;
		endPress();
		if (armed) {
			closeMenu();
			if (dropped) applyDrop(view, dropped);
		}
	});

	for (const ending of ['pointercancel', 'lostpointercapture'] as const) {
		view.registerDomEvent(menuEl, ending, (evt) => {
			if (press?.pointerId === evt.pointerId) endPress();
		});
	}

	view.registerDomEvent(
		menuEl,
		'touchmove',
		(evt) => {
			if (!press) return;
			evt.preventDefault();
			evt.stopPropagation();
		},
		{ passive: false },
	);

	// Suppress Obsidian's long-press context menu on mobile pills.
	view.registerDomEvent(menuEl, 'contextmenu', (evt) => {
		evt.preventDefault();
		evt.stopPropagation();
	});

	view.register(() => {
		clearSwallowReset();
		endPress();
	});
	return {
		swallowsClick: () => {
			clearSwallowReset();
			const swallowed = swallowClick;
			swallowClick = false;
			return swallowed;
		},
		cancel: () => {
			clearSwallowReset();
			swallowClick = false;
			endPress();
		},
	};
}
