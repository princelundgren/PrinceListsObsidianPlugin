import { setTooltip } from 'obsidian';
import { newHeadingDropAt, newItemDropAt, newTextDropAt, type NewHeadingDrop, type NewItemDrop, type ShownRow, type TextDrop } from '../core/drop';
import { edgeStep, MOVE_TOLERANCE_PX } from '../core/touch-drag';
import { isListText } from '../obsidian/marker';
import { addItem } from './add-button';
import { closeCard } from './card';
import { targetOf } from './dom';
import type { RowDragHost } from './drag-host';
import { createDragCancelZone, createInsertShuffleSession, hitInsertOver, measureBoxes, type DragCancelZone, type InsertShuffleSession, type MeasuredBox } from './drag-shuffle-dom';
import { addHeading } from './heading-field';
import type { PrinceListView } from './list-view';
import { shownRows } from './move';
import { clickSwallower } from './swallow-click';
import { openNewText } from './text-editor';
import { onElementWindow } from './window-return';

export type DraggableAddKind = 'item' | 'text' | 'heading';

export const ADD_KIND_ATTR = 'data-add-kind';
const LIFTED_CLASS = 'princelists-new-item-lifted';
const DRAGGING_MENU_CLASS = 'princelists-add-menu-dragging';

export type AddDrop =
	| { kind: 'item'; drop: NewItemDrop }
	| { kind: 'text'; drop: TextDrop }
	| { kind: 'heading'; drop: NewHeadingDrop };

/** Drag hooks returned to `buildAddMenu` so clicks after a drag are swallowed and `close()` cancels active drags. */
export interface AddMenuDrag {
	swallowsClick: () => boolean;
	cancel: () => void;
}

interface PillPress {
	kind: DraggableAddKind;
	pill: HTMLElement;
	pointerId: number;
	isTouch: boolean;
	startX: number;
	startY: number;
	x: number;
	y: number;
	armed: boolean;
	leftEdge: boolean;
	frame: number | null;
	boxes: MeasuredBox[];
	shuffle: InsertShuffleSession | null;
	cancelZone: DragCancelZone | null;
	drop: AddDrop | null;
	captured: boolean;
	menuLabel: string | null;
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

export function applyDrop(view: PrinceListView, aimed: AddDrop): void {
	if (!isListText(view.text)) return;
	if (aimed.kind === 'item') {
		addItem(view, aimed.drop.place);
	} else if (aimed.kind === 'text') {
		openNewText(view, aimed.drop.place);
	} else {
		closeCard(view, { animate: false });
		addHeading(view, aimed.drop.place);
	}
}

/**
 * Lets speed-dial pills (New item, New text, New heading) be dragged onto the list to insert
 * where dropped using Pointer Events on both desktop and mobile, lifting the pill directly under
 * the pointer while rows live-shuffle apart to open the landing gap.
 */
export function enableAddMenuDrag(
	view: PrinceListView,
	menuEl: HTMLElement,
	edgeScroll: RowDragHost['edgeScroll'],
	closeMenu: () => void,
): AddMenuDrag {
	const rowsEl = view.listScrollEl;
	const scrollEl = edgeScroll?.scrollEl ?? null;
	const scrollTop = (): number => scrollEl?.scrollTop ?? 0;
	const originTop = (): number => (scrollEl ?? rowsEl).getBoundingClientRect().top;
	const originLeft = (): number => (scrollEl ?? rowsEl).getBoundingClientRect().left;
	const swallow = clickSwallower();
	let press: PillPress | null = null;
	let cancelCommit: (() => void) | null = null;

	const clearPendingCommit = (): void => {
		cancelCommit?.();
		cancelCommit = null;
	};

	const endPress = (keepShuffle = false): void => {
		if (!keepShuffle) clearPendingCommit();
		if (!press) return;
		if (press.frame !== null) menuEl.win.cancelAnimationFrame(press.frame);
		if (press.captured && typeof press.pill.releasePointerCapture === 'function') {
			try {
				if (press.pill.hasPointerCapture(press.pointerId)) press.pill.releasePointerCapture(press.pointerId);
			} catch {
				// Pointer capture already released.
			}
		}
		if (!keepShuffle) press.shuffle?.clear();
		press.cancelZone?.remove();
		if (press.menuLabel !== null) menuEl.setAttribute('aria-label', press.menuLabel);
		press.pill.removeClass(LIFTED_CLASS);
		press.pill.setCssProps({ '--princelists-lift-x': '', '--princelists-lift-y': '' });
		menuEl.removeClass(DRAGGING_MENU_CLASS);
		view.containerEl.removeClass(DRAGGING_MENU_CLASS);
		const wasArmed = press.armed;
		press = null;
		if (wasArmed) swallow.releaseSoon();
	};

	const update = (current: PillPress): void => {
		current.pill.setCssProps({
			'--princelists-lift-x': `${current.x - current.startX}px`,
			'--princelists-lift-y': `${current.y - current.startY}px`,
		});
		if (!current.armed) return;
		const list = rowsEl.getBoundingClientRect();
		const bottom = edgeScroll ? edgeScroll.visibleBottomEl.getBoundingClientRect().top : list.bottom;
		const cancelling = current.cancelZone?.hit(current.x, current.y) ?? false;
		const inList = !cancelling && current.x >= list.left && current.x <= list.right && current.y >= list.top && current.y <= bottom;
		const y = current.y - originTop() + scrollTop();
		const over = inList ? hitInsertOver(current.boxes, current.x - originLeft(), y) : null;
		const aimed = inList ? aimFor(current.kind, shownRows(rowsEl), over) : null;
		current.drop = aimed;
		current.shuffle?.update(aimed && aimed.drop.line !== null ? { line: aimed.drop.line, above: aimed.drop.above } : null);
	};

	const rawStep = (current: PillPress): number =>
		edgeScroll ? edgeStep(current.y, edgeScroll.scrollEl.getBoundingClientRect().top, edgeScroll.visibleBottomEl.getBoundingClientRect().top) : 0;

	const step = (current: PillPress): number => {
		if (!edgeScroll || current.cancelZone?.hit(current.x, current.y)) return 0;
		const list = rowsEl.getBoundingClientRect();
		if (current.x < list.left || current.x > list.right) return 0;
		return rawStep(current);
	};

	const keepScrolling = (current: PillPress): void => {
		if (rawStep(current) === 0) current.leftEdge = true;
		if (!edgeScroll || !current.armed || !current.leftEdge || current.frame !== null || step(current) === 0) return;
		current.frame = menuEl.win.requestAnimationFrame(() => {
			current.frame = null;
			if (press !== current) return;
			const before = edgeScroll.scrollEl.scrollTop;
			edgeScroll.scrollEl.scrollTop += step(current);
			update(current);
			if (edgeScroll.scrollEl.scrollTop !== before) keepScrolling(current);
		});
	};

	const arm = (current: PillPress): void => {
		current.armed = true;
		swallow.set();
		current.menuLabel = menuEl.getAttribute('aria-label');
		if (current.menuLabel !== null) {
			setTooltip(menuEl, '');
			menuEl.removeAttribute('aria-label');
		}
		closeCard(view, { animate: false });
		current.boxes = measureBoxes(rowsEl, originLeft(), originTop(), scrollTop());
		current.shuffle = createInsertShuffleSession(rowsEl, current.boxes, current.kind);
		current.cancelZone = createDragCancelZone(view.containerEl);
		current.pill.addClass(LIFTED_CLASS);
		menuEl.addClass(DRAGGING_MENU_CLASS);
		view.containerEl.addClass(DRAGGING_MENU_CLASS);
		if (!current.captured && typeof current.pill.setPointerCapture === 'function') {
			try {
				current.pill.setPointerCapture(current.pointerId);
				current.captured = true;
			} catch {
				current.captured = false;
			}
		}
	};

	view.registerDomEvent(menuEl, 'pointerdown', (evt) => {
		if (!evt.isPrimary) return;
		const isTouch = evt.pointerType === 'touch';
		if (!isTouch && (evt.button !== 0 || evt.shiftKey || evt.ctrlKey || evt.metaKey || evt.altKey)) return;
		swallow.reset();
		const pill = targetOf(evt)?.closest<HTMLElement>(`[${ADD_KIND_ATTR}]`) ?? null;
		const kind = kindOf(pill);
		if (!pill || !kind) return;
		endPress();
		let captured = false;
		if (isTouch && typeof pill.setPointerCapture === 'function') {
			try {
				pill.setPointerCapture(evt.pointerId);
				captured = true;
			} catch {
				captured = false;
			}
		}
		press = {
			kind,
			pill,
			pointerId: evt.pointerId,
			isTouch,
			startX: evt.clientX,
			startY: evt.clientY,
			x: evt.clientX,
			y: evt.clientY,
			armed: false,
			leftEdge: false,
			frame: null,
			boxes: [],
			shuffle: null,
			cancelZone: null,
			drop: null,
			captured,
			menuLabel: null,
		};
	});

	onElementWindow(view, menuEl, (win) => {
		view.registerDomEvent(win, 'pointermove', (evt) => {
			if (menuEl.win !== win || !press || press.pointerId !== evt.pointerId) return;
			press.x = evt.clientX;
			press.y = evt.clientY;
			if (!press.armed && Math.hypot(press.x - press.startX, press.y - press.startY) > MOVE_TOLERANCE_PX) {
				arm(press);
			}
			if (press.armed || press.isTouch) {
				update(press);
				keepScrolling(press);
			}
		});
		view.registerDomEvent(win, 'pointerup', (evt) => {
			if (menuEl.win !== win || !press || press.pointerId !== evt.pointerId) return;
			press.x = evt.clientX;
			press.y = evt.clientY;
			const armed = press.armed;
			if (armed) update(press);
			const dropped = armed ? press.drop : null;
			const shuffle = dropped ? press.shuffle : null;
			endPress(Boolean(shuffle));
			if (armed) {
				closeMenu();
				if (dropped) {
					if (shuffle) {
						clearPendingCommit();
						cancelCommit = shuffle.commit(() => applyDrop(view, dropped));
					} else {
						applyDrop(view, dropped);
					}
				}
			}
		});
		view.registerDomEvent(win, 'pointercancel', (evt) => {
			if (menuEl.win === win && press?.pointerId === evt.pointerId) endPress();
		});
		view.registerDomEvent(win, 'blur', () => {
			if (menuEl.win === win && press) endPress();
		});
		view.registerDomEvent(win, 'resize', () => {
			if (menuEl.win === win && press) endPress();
		});
	});

	if (scrollEl) {
		view.registerDomEvent(
			scrollEl,
			'scroll',
			() => {
				if (press?.armed) update(press);
			},
			{ passive: true },
		);
	}

	view.registerDomEvent(menuEl, 'lostpointercapture', (evt) => {
		if (press?.pointerId === evt.pointerId) endPress();
	});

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
		endPress();
		swallow.reset();
	});

	return {
		swallowsClick: () => swallow.take(),
		cancel: () => {
			if (!press) return;
			endPress();
			swallow.reset();
		},
	};
}
