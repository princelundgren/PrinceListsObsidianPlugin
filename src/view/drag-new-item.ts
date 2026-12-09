import { setTooltip } from 'obsidian';
import { newItemDropAt } from '../core/drop';
import type { ItemPlace } from '../core/list-actions';
import { edgeStep, MOVE_TOLERANCE_PX } from '../core/touch-drag';
import { closeCard } from './card';
import type { RowDragHost } from './drag-host';
import { createDragCancelZone, createInsertShuffleSession, hitInsertOver, measureBoxes, type DragCancelZone, type InsertShuffleSession, type MeasuredBox } from './drag-shuffle-dom';
import type { PrinceListView } from './list-view';
import { shownRows } from './move';
import { clickSwallower } from './swallow-click';
import { onElementWindow } from './window-return';

const LIFTED_CLASS = 'princelists-new-item-lifted';

/** Ends a drag of the floating "+" with the place it was dropped on. */
type AddAt = (place: ItemPlace) => void;

/** Touch hold on the floating "+" that opens its speed-dial menu instead of dragging. */
export interface TouchHoldOptions {
	holdMs: number;
	isMenuOpen: () => boolean;
	onHold: () => void;
}

interface Press {
	pointerId: number;
	isTouch: boolean;
	startX: number;
	startY: number;
	x: number;
	y: number;
	/** Set once the pointer has moved past the tolerance: only then is the press a drag. */
	armed: boolean;
	/** Set once the pointer is out of the edge zones: the "+" starts in the bottom one, which mustn't scroll at once. */
	leftEdge: boolean;
	frame: number | null;
	holdTimer: number | null;
	boxes: MeasuredBox[];
	shuffle: InsertShuffleSession | null;
	cancelZone: DragCancelZone | null;
	place: ItemPlace | null;
	captured: boolean;
	tooltip: string | null;
}

/**
 * Lets the floating "+" be dragged onto the list (spec, "The floating "+" button") using Pointer
 * Events on both desktop and mobile, lifting the button directly under the pointer while rows
 * live-shuffle apart to open the landing gap. Returns a check the button's click listener asks
 * first: true once after a drag or touch hold, so the release adds nothing more.
 */
export function enableNewItemDrag(
	view: PrinceListView,
	button: HTMLElement,
	edgeScroll: RowDragHost['edgeScroll'],
	addAt: AddAt,
	touchHold?: TouchHoldOptions,
): () => boolean {
	const rowsEl = view.listScrollEl;
	const scrollEl = edgeScroll?.scrollEl ?? null;
	const scrollTop = (): number => scrollEl?.scrollTop ?? 0;
	const originTop = (): number => (scrollEl ?? rowsEl).getBoundingClientRect().top;
	const originLeft = (): number => (scrollEl ?? rowsEl).getBoundingClientRect().left;
	const swallow = clickSwallower();
	let press: Press | null = null;
	let cancelCommit: (() => void) | null = null;
	// The pointerId of a touch hold that opened the menu, until its pointerup/pointercancel,
	// so lostpointercapture or secondary fingers do not clear the click guard early.
	let heldPointerId: number | null = null;

	const clearPendingCommit = (): void => {
		cancelCommit?.();
		cancelCommit = null;
	};

	const endPress = (keepShuffle = false): void => {
		if (!keepShuffle) clearPendingCommit();
		if (!press) return;
		if (press.holdTimer !== null) window.clearTimeout(press.holdTimer);
		if (press.frame !== null) button.win.cancelAnimationFrame(press.frame);
		if (press.captured && typeof button.releasePointerCapture === 'function') {
			try {
				if (button.hasPointerCapture(press.pointerId)) button.releasePointerCapture(press.pointerId);
			} catch {
				// Pointer capture already released.
			}
		}
		if (!keepShuffle) press.shuffle?.clear();
		press.cancelZone?.remove();
		if (press.tooltip !== null) setTooltip(button, press.tooltip);
		button.removeClass(LIFTED_CLASS);
		button.setCssProps({ '--princelists-lift-x': '', '--princelists-lift-y': '' });
		press = null;
	};

	// Past the list's edges, or under the navbar, a drop adds nothing.
	const update = (current: Press): void => {
		button.setCssProps({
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
		const aimed = inList ? newItemDropAt(shownRows(rowsEl), over) : null;
		current.place = aimed?.place ?? null;
		current.shuffle?.update(aimed && aimed.line !== null ? { line: aimed.line, above: aimed.above } : null);
	};

	const rawStep = (current: Press): number =>
		edgeScroll ? edgeStep(current.y, edgeScroll.scrollEl.getBoundingClientRect().top, edgeScroll.visibleBottomEl.getBoundingClientRect().top) : 0;

	const step = (current: Press): number => {
		if (!edgeScroll || current.cancelZone?.hit(current.x, current.y)) return 0;
		const list = rowsEl.getBoundingClientRect();
		if (current.x < list.left || current.x > list.right) return 0;
		return rawStep(current);
	};

	const keepScrolling = (current: Press): void => {
		if (rawStep(current) === 0) current.leftEdge = true;
		if (!edgeScroll || !current.armed || !current.leftEdge || current.frame !== null || step(current) === 0) return;
		current.frame = button.win.requestAnimationFrame(() => {
			current.frame = null;
			if (press !== current) return;
			const before = edgeScroll.scrollEl.scrollTop;
			edgeScroll.scrollEl.scrollTop += step(current);
			update(current);
			if (edgeScroll.scrollEl.scrollTop !== before) keepScrolling(current);
		});
	};

	const arm = (current: Press): void => {
		if (current.holdTimer !== null) {
			window.clearTimeout(current.holdTimer);
			current.holdTimer = null;
		}
		current.armed = true;
		swallow.set();
		current.tooltip = button.getAttribute('aria-label');
		if (current.tooltip) setTooltip(button, '');
		closeCard(view, { animate: false });
		current.boxes = measureBoxes(rowsEl, originLeft(), originTop(), scrollTop());
		current.shuffle = createInsertShuffleSession(rowsEl, current.boxes, 'item');
		current.cancelZone = createDragCancelZone(view.containerEl);
		button.addClass(LIFTED_CLASS);
		if (!current.captured && typeof button.setPointerCapture === 'function') {
			try {
				button.setPointerCapture(current.pointerId);
				current.captured = true;
			} catch {
				current.captured = false;
			}
		}
	};

	view.registerDomEvent(button, 'pointerdown', (evt) => {
		if (!evt.isPrimary) return;
		heldPointerId = null;
		swallow.reset();
		if (touchHold?.isMenuOpen()) return;
		const isTouch = evt.pointerType === 'touch';
		if (!isTouch && (evt.button !== 0 || evt.shiftKey || evt.ctrlKey || evt.metaKey || evt.altKey)) return;
		endPress();
		let captured = false;
		if (isTouch && typeof button.setPointerCapture === 'function') {
			try {
				button.setPointerCapture(evt.pointerId);
				captured = true;
			} catch {
				captured = false;
			}
		}
		const holdTimer =
			isTouch && touchHold
				? window.setTimeout(() => {
						if (!press || press.armed) return;
						heldPointerId = started.pointerId;
						swallow.set();
						endPress();
						touchHold.onHold();
					}, touchHold.holdMs)
				: null;
		const started: Press = {
			pointerId: evt.pointerId,
			isTouch,
			startX: evt.clientX,
			startY: evt.clientY,
			x: evt.clientX,
			y: evt.clientY,
			armed: false,
			leftEdge: false,
			frame: null,
			holdTimer,
			boxes: [],
			shuffle: null,
			cancelZone: null,
			place: null,
			captured,
			tooltip: null,
		};
		press = started;
	});

	onElementWindow(view, button, (win) => {
		view.registerDomEvent(win, 'pointermove', (evt) => {
			if (button.win !== win || !press || press.pointerId !== evt.pointerId) return;
			press.x = evt.clientX;
			press.y = evt.clientY;
			if (!press.armed) {
				if (touchHold?.isMenuOpen()) {
					endPress();
					return;
				}
				if (Math.hypot(press.x - press.startX, press.y - press.startY) > MOVE_TOLERANCE_PX) {
					arm(press);
				}
			}
			if (press.armed || press.isTouch) {
				update(press);
				keepScrolling(press);
			}
		});
		view.registerDomEvent(win, 'pointerup', (evt) => {
			if (button.win !== win) return;
			if (evt.pointerId === heldPointerId) {
				heldPointerId = null;
				swallow.releaseSoon();
			}
			if (!press || press.pointerId !== evt.pointerId) return;
			press.x = evt.clientX;
			press.y = evt.clientY;
			const wasArmed = press.armed;
			if (wasArmed) {
				swallow.releaseSoon();
				update(press);
			}
			const place = wasArmed ? press.place : null;
			const shuffle = place ? press.shuffle : null;
			endPress(Boolean(shuffle));
			if (place) {
				if (shuffle) {
					clearPendingCommit();
					cancelCommit = shuffle.commit(() => addAt(place));
				} else {
					addAt(place);
				}
			}
		});
		view.registerDomEvent(win, 'pointercancel', (evt) => {
			if (button.win !== win) return;
			if (evt.pointerId === heldPointerId) {
				heldPointerId = null;
				swallow.releaseSoon();
			}
			if (press?.pointerId === evt.pointerId) {
				if (press.armed) swallow.releaseSoon();
				endPress();
			}
		});
		view.registerDomEvent(
			win,
			'keydown',
			(evt) => {
				if (button.win !== win || !press?.armed || evt.key !== 'Escape') return;
				evt.preventDefault();
				evt.stopPropagation();
				heldPointerId = press.pointerId;
				endPress();
			},
			{ capture: true },
		);
		const cancelOnWindowEvent = (): void => {
			if (button.win !== win) return;
			if (press?.armed || heldPointerId !== null) {
				heldPointerId = null;
				swallow.releaseSoon();
			}
			endPress();
		};
		view.registerDomEvent(win, 'blur', cancelOnWindowEvent);
		view.registerDomEvent(win, 'resize', cancelOnWindowEvent);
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

	view.registerDomEvent(button, 'lostpointercapture', (evt) => {
		if (press?.pointerId === evt.pointerId) {
			if (press.armed) swallow.releaseSoon();
			endPress();
		}
	});
	view.registerDomEvent(
		button,
		'touchmove',
		(evt) => {
			if (!press) return;
			evt.preventDefault();
			evt.stopPropagation();
		},
		{ passive: false },
	);
	view.register(() => {
		heldPointerId = null;
		swallow.reset();
		endPress();
	});
	return () => swallow.take();
}
