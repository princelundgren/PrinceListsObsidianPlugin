import { setIcon } from 'obsidian';
import { carriedLinesFor, computeInsertShuffle, computeShuffle, hitBoxesFor, type DropSlot, type DropTarget, type ShuffleBox } from '../core/drag-shuffle';
import type { ShownRow } from '../core/drop';
import type { TrackedLine } from '../core/editing';
import { overGrid, overRow } from '../core/touch-drag';
import { GALLERY_TILE_CLASS } from './gallery-tile';
import { markDrop, markDropLine, type RowDrop } from './move';
import { ownElements } from './own-rows';
import { DRAGGING_CLASS, HEADING_CLASS, ITEM_CLASS, LINE_ATTR, lineOf, TEXT_CLASS } from './render-list';

export { DRAGGING_CLASS };
export const SHIFTED_CLASS = 'princelists-shifted';
export const SETTLING_CLASS = 'princelists-settling';
export const DRAG_HIDDEN_CLASS = 'princelists-drag-hidden';
export const DROP_SLOT_CLASS = 'princelists-drop-slot';
export const DRAG_CANCEL_CLASS = 'princelists-drag-cancel';
const CANCEL_PAD_PX = 12;
const SETTLE_MS = 220;
const POST_DROP_CLEAR_MS = 250;
const SHIFT_X = '--princelists-shift-x';
const SHIFT_Y = '--princelists-shift-y';
const LIFT_X = '--princelists-lift-x';
const LIFT_Y = '--princelists-lift';
const SLOT_X = '--princelists-slot-x';
const SLOT_Y = '--princelists-slot-y';
const SLOT_W = '--princelists-slot-w';
const SLOT_H = '--princelists-slot-h';

export interface MeasuredBox extends ShuffleBox {
	el: HTMLElement;
}

/**
 * Measures every shown row, heading, text and gallery tile inside `rowsEl` in scroller content
 * coordinates, assigning contiguous grid IDs to gallery tiles that share a grid container.
 */
export function measureBoxes(
	rowsEl: HTMLElement,
	originLeft: number,
	originTop: number,
	scrollTop: number,
): MeasuredBox[] {
	const gridMeta = new Map<HTMLElement, { id: number; cols?: number; colGap?: number }>();
	let nextGrid = 0;
	const readGridMeta = (parent: HTMLElement): { id: number; cols?: number; colGap?: number } => {
		const existing = gridMeta.get(parent);
		if (existing) return existing;
		let cols: number | undefined;
		let colGap: number | undefined;
		if (typeof rowsEl.win.getComputedStyle === 'function') {
			const style = rowsEl.win.getComputedStyle(parent);
			const tracks = style.gridTemplateColumns?.trim().split(/\s+/).filter(Boolean) ?? [];
			if (tracks.length > 0 && tracks.every((t) => t.endsWith('px'))) cols = tracks.length;
			const parsedGap = parseFloat(style.columnGap);
			if (!Number.isNaN(parsedGap)) colGap = parsedGap;
		}
		const meta = { id: nextGrid++, cols, colGap };
		gridMeta.set(parent, meta);
		return meta;
	};
	return ownElements(rowsEl, `[${LINE_ATTR}]`).map((el) => {
		const rect = el.getBoundingClientRect();
		const horizontal = el.hasClass(GALLERY_TILE_CLASS);
		const meta = horizontal && el.parentElement ? readGridMeta(el.parentElement) : null;
		const kind: ShownRow['kind'] = el.hasClass(HEADING_CLASS)
			? 'heading'
			: el.hasClass(ITEM_CLASS)
				? 'item'
				: el.hasClass(TEXT_CLASS)
					? 'text'
					: 'untouched';
		return {
			el,
			line: lineOf(el) as number,
			kind,
			left: rect.left - originLeft,
			right: rect.right - originLeft,
			top: rect.top - originTop + scrollTop,
			bottom: rect.bottom - originTop + scrollTop,
			horizontal,
			grid: meta ? meta.id : null,
			...(meta?.cols ? { gridCols: meta.cols } : {}),
			...(meta?.colGap !== undefined ? { gridColGap: meta.colGap } : {}),
		};
	});
}

/** Hit-tests `boxes` at scroller coordinates `(x, y)`, compacting carried lines on heading and multi-select drags. */
export function hitOver(
	boxes: readonly MeasuredBox[],
	draggedLine: number,
	others: readonly TrackedLine[] | null,
	x: number,
	y: number,
): { line: number; below: boolean } | null {
	const current = boxes.map((box) => ({ ...box, line: lineOf(box.el) ?? box.line }));
	const otherLines = others ? others.flatMap((row) => (row.line === null ? [] : [row.line])) : null;
	const carried = carriedLinesFor(
		current.map(({ line, kind }) => ({ line, kind })),
		draggedLine,
		otherLines,
	);
	const targetBoxes = hitBoxesFor(current, draggedLine, carried);
	if (targetBoxes.some((box) => box.horizontal)) return overGrid(targetBoxes, x, y);
	return overRow(targetBoxes, y);
}

/** Hit-tests `boxes` at scroller coordinates `(x, y)` for an insertion drag ("+" or speed-dial pill). */
export function hitInsertOver(
	boxes: readonly MeasuredBox[],
	x: number,
	y: number,
): { line: number; below: boolean } | null {
	const current = boxes.map((box) => ({ ...box, line: lineOf(box.el) ?? box.line }));
	if (current.some((box) => box.horizontal)) return overGrid(current, x, y);
	return overRow(current, y);
}

/** Manages live-shuffle classes and CSS transform offsets for one active pointer drag. */
export interface ShuffleSession {
	update(draggedLine: number | null, others: readonly TrackedLine[] | null, drop: RowDrop | null, showOriginSlot?: boolean): void;
	/**
	 * Glides the lifted element smoothly into its landing slot (or back to origin when `onDrop` is
	 * null), then runs `onDrop` and cleans up transforms once the list redraws. Returns a `flush`
	 * function that finishes immediately if another drag starts or the view unloads.
	 */
	settle(onDrop: (() => void) | null, onCleanup: () => void): () => void;
	clear(): void;
}

function dropTargetOf(drop: RowDrop | null): DropTarget | null {
	if (!drop) return null;
	const target =
		'item' in drop
			? drop.item
			: 'section' in drop
				? drop.section
				: 'text' in drop
					? drop.text
					: 'group' in drop
						? drop.group
						: null;
	return target ? { line: target.line, above: target.above } : null;
}

function syncSlot(slotEl: HTMLElement, slot: DropSlot | null | undefined): void {
	if (!slot) {
		slotEl.removeClass('is-visible', 'is-moving');
		return;
	}
	const wasVisible = slotEl.hasClass('is-visible');
	slotEl.toggleClass('is-moving', wasVisible);
	slotEl.setCssProps({
		[SLOT_X]: `${slot.left}px`,
		[SLOT_Y]: `${slot.top}px`,
		[SLOT_W]: `${slot.width}px`,
		[SLOT_H]: `${slot.height}px`,
	});
	slotEl.toggleClass('is-tile', slot.tile);
	slotEl.addClass('is-visible');
}

export function createShuffleSession(
	rowsEl: HTMLElement,
	liftedEl: HTMLElement,
	boxes: readonly MeasuredBox[],
): ShuffleSession {
	const animated = new Set<HTMLElement>();
	const hidden = new Set<HTMLElement>();
	let marked: HTMLElement | null = null;
	let lastLanding: { dx: number; dy: number } | null = null;
	const slotEl = rowsEl.createDiv({ cls: DROP_SLOT_CLASS, attr: { 'aria-hidden': 'true' } });

	rowsEl.addClass(DRAGGING_CLASS);
	for (const box of boxes) {
		if (box.el !== liftedEl) {
			box.el.addClass(SHIFTED_CLASS);
			box.el.setCssProps({ [SHIFT_X]: '0px', [SHIFT_Y]: '0px' });
			animated.add(box.el);
		}
	}

	const syncHidden = (carried: ReadonlySet<number>, byLine: ReadonlyMap<number, HTMLElement>): void => {
		for (const el of hidden) {
			const line = lineOf(el);
			if (line === null || !carried.has(line)) {
				el.removeClass(DRAG_HIDDEN_CLASS);
				hidden.delete(el);
			}
		}
		for (const line of carried) {
			const el = byLine.get(line);
			if (!el || el === liftedEl || hidden.has(el)) continue;
			el.addClass(DRAG_HIDDEN_CLASS);
			hidden.add(el);
		}
	};

	const clear = (): void => {
		rowsEl.removeClass(DRAGGING_CLASS);
		liftedEl.removeClass(SETTLING_CLASS);
		slotEl.remove();
		for (const el of animated) {
			el.removeClass(SHIFTED_CLASS);
			el.setCssProps({ [SHIFT_X]: '', [SHIFT_Y]: '' });
		}
		animated.clear();
		for (const el of hidden) el.removeClass(DRAG_HIDDEN_CLASS);
		hidden.clear();
		marked = markDrop(rowsEl, marked, null);
	};

	return {
		update(draggedLine, others, drop, showOriginSlot = false) {
			if (draggedLine === null) {
				lastLanding = null;
				for (const el of animated) el.setCssProps({ [SHIFT_X]: '0px', [SHIFT_Y]: '0px' });
				for (const el of hidden) el.removeClass(DRAG_HIDDEN_CLASS);
				hidden.clear();
				syncSlot(slotEl, null);
				marked = markDrop(rowsEl, marked, null);
				return;
			}
			const otherLines = others ? others.flatMap((row) => (row.line === null ? [] : [row.line])) : null;
			const currentBoxes = boxes.map((box) => ({ ...box, line: lineOf(box.el) ?? box.line }));
			const shown: ShownRow[] = currentBoxes.map(({ line, kind }) => ({ line, kind }));
			const carried = carriedLinesFor(shown, draggedLine, otherLines);
			const target = dropTargetOf(drop) ?? (showOriginSlot ? { line: draggedLine, above: true } : null);
			syncHidden(target ? new Set(carried) : new Set(), new Map(currentBoxes.map((box) => [box.line, box.el])));
			const plan = computeShuffle(currentBoxes, draggedLine, carried, target);
			lastLanding = drop ? plan.landing : null;
			const shiftsByLine = new Map(plan.shifts.map((shift) => [shift.line, shift]));
			for (const box of currentBoxes) {
				if (box.el === liftedEl) continue;
				const shift = shiftsByLine.get(box.line);
				box.el.setCssProps({
					[SHIFT_X]: shift ? `${shift.dx}px` : '0px',
					[SHIFT_Y]: shift ? `${shift.dy}px` : '0px',
				});
			}
			syncSlot(slotEl, plan.slot);
			marked = markDrop(rowsEl, marked, plan.showLine ? drop : null);
		},
		settle(onDrop, onCleanup) {
			const win = rowsEl.win;
			const animate =
				liftedEl.isConnected &&
				typeof win.matchMedia === 'function' &&
				!win.matchMedia('(prefers-reduced-motion: reduce)').matches;
			if (!animate) {
				clear();
				onDrop?.();
				onCleanup();
				return () => {};
			}

			let dropped = false;
			let cleaned = false;
			let glideTimer: number | null = null;
			let clearTimer: number | null = null;
			let observer: MutationObserver | null = null;

			const finishCleanup = (): void => {
				if (cleaned) return;
				cleaned = true;
				if (clearTimer !== null) win.clearTimeout(clearTimer);
				clearTimer = null;
				observer?.disconnect();
				observer = null;
				clear();
				onCleanup();
			};

			const onGlideEnd = (): void => {
				if (dropped) return;
				dropped = true;
				if (glideTimer !== null) win.clearTimeout(glideTimer);
				glideTimer = null;
				liftedEl.removeEventListener('transitionend', onTransitionEnd);
				if (!onDrop || !liftedEl.isConnected) {
					finishCleanup();
					return;
				}
				const hadCarried = hidden.size > 0;
				const beforeRects = new Map<HTMLElement, DOMRect>();
				const hiddenBefore = new Set<HTMLElement>(hidden);
				const stackRect = hadCarried ? liftedEl.getBoundingClientRect() : null;
				if (hadCarried) {
					for (const el of animated) {
						if (!hidden.has(el) && el.isConnected) beforeRects.set(el, el.getBoundingClientRect());
					}
				}
				const finishAndFlip = (): void => {
					finishCleanup();
					if (!hadCarried || !stackRect) return;
					for (const el of ownElements(rowsEl, `[${LINE_ATTR}]`)) {
						if (typeof el.animate !== 'function') continue;
						const after = el.getBoundingClientRect();
						const before = beforeRects.get(el);
						if (before) {
							const dx = before.left - after.left;
							const dy = before.top - after.top;
							if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
								el.animate(
									[{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
									{ duration: 150, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
								);
							}
						} else if (hiddenBefore.has(el)) {
							const dx = stackRect.left - after.left;
							const dy = stackRect.top - after.top;
							el.animate(
								[
									{ transform: `translate3d(${dx}px, ${dy}px, 0)`, opacity: 0 },
									{ transform: 'translate3d(0, 0, 0)', opacity: 1 },
								],
								{ duration: 150, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
							);
						}
					}
				};
				if (typeof MutationObserver === 'function') {
					observer = new MutationObserver(() => finishAndFlip());
					observer.observe(rowsEl, { childList: true, subtree: true });
				}
				clearTimer = win.setTimeout(finishCleanup, POST_DROP_CLEAR_MS);
				onDrop();
			};

			const onTransitionEnd = (evt: TransitionEvent): void => {
				if (evt.target === liftedEl && evt.propertyName === 'transform') onGlideEnd();
			};

			rowsEl.removeClass(DRAGGING_CLASS);
			syncSlot(slotEl, null);
			marked = markDrop(rowsEl, marked, null);
			const target = onDrop && lastLanding ? lastLanding : { dx: 0, dy: 0 };
			if (!onDrop) {
				for (const el of animated) el.setCssProps({ [SHIFT_X]: '0px', [SHIFT_Y]: '0px' });
			}
			liftedEl.addClass(SETTLING_CLASS);
			liftedEl.setCssProps({ [LIFT_X]: `${target.dx}px`, [LIFT_Y]: `${target.dy}px` });
			liftedEl.addEventListener('transitionend', onTransitionEnd);
			glideTimer = win.setTimeout(onGlideEnd, SETTLE_MS);

			return () => {
				if (!dropped) {
					dropped = true;
					if (glideTimer !== null) win.clearTimeout(glideTimer);
					liftedEl.removeEventListener('transitionend', onTransitionEnd);
					clear();
					onDrop?.();
					finishCleanup();
					return;
				}
				finishCleanup();
			};
		},
		clear,
	};
}

/** Manages live-shuffle classes and CSS transform offsets while dragging a new item, text or heading. */
export interface InsertShuffleSession {
	update(target: DropTarget | null): void;
	/** Holds the drop slot and row shifts across the async insert until `rowsEl` mutates or a failsafe timeout fires. Returns a cancel function. */
	commit(onCommit: () => void): () => void;
	clear(): void;
}

export function createInsertShuffleSession(
	rowsEl: HTMLElement,
	boxes: readonly MeasuredBox[],
	kind: 'item' | 'text' | 'heading',
): InsertShuffleSession {
	const animated = new Set<HTMLElement>();
	let marked: HTMLElement | null = null;
	const slotEl = rowsEl.createDiv({ cls: DROP_SLOT_CLASS, attr: { 'aria-hidden': 'true' } });

	rowsEl.addClass(DRAGGING_CLASS);
	for (const box of boxes) {
		box.el.addClass(SHIFTED_CLASS);
		box.el.setCssProps({ [SHIFT_X]: '0px', [SHIFT_Y]: '0px' });
		animated.add(box.el);
	}

	const clear = (): void => {
		rowsEl.removeClass(DRAGGING_CLASS);
		slotEl.remove();
		for (const el of animated) {
			el.removeClass(SHIFTED_CLASS);
			el.setCssProps({ [SHIFT_X]: '', [SHIFT_Y]: '' });
		}
		animated.clear();
		marked = markDropLine(rowsEl, marked, null);
	};

	return {
		update(target) {
			const currentBoxes = boxes.map((box) => ({ ...box, line: lineOf(box.el) ?? box.line }));
			const plan = computeInsertShuffle(currentBoxes, kind, target);
			const shiftsByLine = new Map(plan.shifts.map((shift) => [shift.line, shift]));
			for (const box of currentBoxes) {
				const shift = shiftsByLine.get(box.line);
				box.el.setCssProps({
					[SHIFT_X]: shift ? `${shift.dx}px` : '0px',
					[SHIFT_Y]: shift ? `${shift.dy}px` : '0px',
				});
			}
			syncSlot(slotEl, plan.slot);
			marked = markDropLine(rowsEl, marked, plan.showLine ? target : null);
		},
		commit(onCommit) {
			const win = rowsEl.win;
			let done = false;
			let timer: number | null = null;
			let observer: MutationObserver | null = null;
			const finish = (): void => {
				if (done) return;
				done = true;
				if (timer !== null) win.clearTimeout(timer);
				timer = null;
				observer?.disconnect();
				observer = null;
				clear();
			};
			if (typeof MutationObserver === 'function') {
				observer = new MutationObserver(() => finish());
				observer.observe(rowsEl, { childList: true, subtree: true });
			}
			timer = win.setTimeout(finish, POST_DROP_CLEAR_MS);
			onCommit();
			return finish;
		},
		clear,
	};
}

/** Bottom-right "×" cancel target shown while dragging "+" or a speed-dial pill. */
export interface DragCancelZone {
	/** Returns true when `(x, y)` is over the cancel zone and updates its active highlight. */
	hit(x: number, y: number): boolean;
	remove(): void;
}

export function createDragCancelZone(containerEl: HTMLElement): DragCancelZone {
	const el = containerEl.createDiv({ cls: DRAG_CANCEL_CLASS, attr: { 'aria-hidden': 'true' } });
	setIcon(el, 'x');
	return {
		hit(x, y) {
			const rect = el.getBoundingClientRect();
			const over =
				(rect.width > 0 || rect.height > 0) &&
				x >= rect.left - CANCEL_PAD_PX &&
				x <= rect.right + CANCEL_PAD_PX &&
				y >= rect.top - CANCEL_PAD_PX &&
				y <= rect.bottom + CANCEL_PAD_PX;
			el.toggleClass('is-active', over);
			return over;
		},
		remove() {
			el.remove();
		},
	};
}
