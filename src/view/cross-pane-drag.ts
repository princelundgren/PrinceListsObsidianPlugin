import { newItemDropAt } from '../core/drop';
import type { ItemPlace } from '../core/list-actions';
import { edgeStep } from '../core/touch-drag';
import {
	createInsertShuffleSession,
	hitInsertOver,
	measureBoxes,
	type InsertShuffleSession,
	type MeasuredBox,
} from './drag-shuffle-dom';
import { shownRows } from './move';
import { GALLERY_TILE_CLASS } from './gallery-tile';
import { LINE_ATTR } from './render-list';

export const GHOST_CLASS = 'princelists-drag-ghost';
export const GHOST_SOURCE_CLASS = 'princelists-ghost-source';
export const CROSS_TARGET_CLASS = 'princelists-cross-target';

const GHOST_X = '--princelists-ghost-x';
const GHOST_Y = '--princelists-ghost-y';
const GHOST_W = '--princelists-ghost-w';
const GHOST_H = '--princelists-ghost-h';
const LIFT_X = '--princelists-lift-x';
const LIFT_Y = '--princelists-lift';

export interface CrossPaneTarget {
	readonly containerEl: HTMLElement;
	readonly rowsEl: HTMLElement;
	readonly scrollEl: HTMLElement;
	/** Bottom edge of the visible scroll area in viewport coordinates. */
	visibleBottom(): number;
	readonly sorted: boolean;
	dropItems(rows: readonly number[], place: ItemPlace): void;
}

export interface CrossPaneHost {
	targets(): CrossPaneTarget[];
	canDragCrossPane(line: number, others: readonly { line: number | null }[] | null): boolean;
}

export interface CrossPaneSession {
	/** Updates the floating ghost and target drop slot. Returns true while over an eligible target pane. */
	update(x: number, y: number): boolean;
	/** Edge-scroll step for the hovered target pane, or 0. */
	scrollStep(y: number): number;
	/** Scrolls the hovered target pane by `by` px and returns whether `scrollTop` changed. */
	scrollBy(by: number): boolean;
	/** True when aimed at a valid landing spot in another pane. */
	hasDrop(): boolean;
	/** Commits the cross-pane drop and removes the ghost. Returns a cancel handle for the post-drop hold. */
	commit(rows: readonly number[]): () => void;
	/** Clears the floating ghost and any active target shuffle without dropping. */
	clear(): void;
}

interface ActiveTarget {
	target: CrossPaneTarget;
	boxes: MeasuredBox[];
	shuffle: InsertShuffleSession;
	place: ItemPlace | null;
}

function visibleRect(target: CrossPaneTarget, sourceWin: Window): DOMRect | null {
	if (target.sorted || !target.rowsEl.isConnected || target.rowsEl.win !== sourceWin) return null;
	const rect = target.rowsEl.getBoundingClientRect();
	return rect.width > 0 && rect.height > 0 ? rect : null;
}

/** True when `target` is a visible, unsorted pane in `sourceWin` (excludes hidden background tabs). */
export function isVisibleCrossTarget(target: CrossPaneTarget, sourceWin: Window): boolean {
	return visibleRect(target, sourceWin) !== null;
}

/** True when `(x, y)` lies inside `target`'s visible, unoccluded list area in `sourceWin`. */
export function isPointInCrossTarget(
	target: CrossPaneTarget,
	sourceWin: Window,
	x: number,
	y: number,
): boolean {
	const rect = visibleRect(target, sourceWin);
	if (!rect) return false;
	const visibleBottom = target.visibleBottom();
	const bottom = visibleBottom > rect.top ? Math.min(rect.bottom, visibleBottom) : rect.bottom;
	if (x < rect.left || x > rect.right || y < rect.top || y > bottom) return false;
	const top = target.rowsEl.doc.elementFromPoint?.(x, y);
	if (top && !target.containerEl.contains(top)) return false;
	return true;
}

/**
 * Manages the floating ghost and destination-pane live shuffle while a desktop pointer drag moves
 * an item (or item selection) outside its source list pane toward another open list pane.
 */
export function createCrossPaneSession(
	sourceRow: HTMLElement,
	sourceRowsEl: HTMLElement,
	host: CrossPaneHost,
): CrossPaneSession {
	const ghost = sourceRowsEl.doc.createElement('div');
	ghost.addClass(GHOST_CLASS);
	if (sourceRow.hasClass(GALLERY_TILE_CLASS)) ghost.addClass('princelists-gallery');
	ghost.setAttribute('aria-hidden', 'true');
	const clone = sourceRow.cloneNode(true) as HTMLElement;
	clone.removeAttribute(LINE_ATTR);
	clone.removeClass(GHOST_SOURCE_CLASS, 'princelists-settling');
	clone.setCssProps({ [LIFT_X]: '', [LIFT_Y]: '' });
	ghost.appendChild(clone);
	sourceRowsEl.doc.body.appendChild(ghost);
	sourceRow.addClass(GHOST_SOURCE_CLASS);

	let active: ActiveTarget | null = null;

	const syncGhost = (): void => {
		const rect = sourceRow.getBoundingClientRect();
		ghost.setCssProps({
			[GHOST_X]: `${rect.left}px`,
			[GHOST_Y]: `${rect.top}px`,
			[GHOST_W]: `${rect.width}px`,
			[GHOST_H]: `${rect.height}px`,
		});
	};

	const clearActive = (): void => {
		if (!active) return;
		active.target.rowsEl.removeClass(CROSS_TARGET_CLASS);
		active.shuffle.clear();
		active = null;
	};

	const removeGhost = (): void => {
		ghost.remove();
		sourceRow.removeClass(GHOST_SOURCE_CLASS);
	};

	const enterTarget = (target: CrossPaneTarget): ActiveTarget => {
		const scrollRect = target.scrollEl.getBoundingClientRect();
		const boxes = measureBoxes(target.rowsEl, scrollRect.left, scrollRect.top, target.scrollEl.scrollTop);
		const shuffle = createInsertShuffleSession(target.rowsEl, boxes, 'item');
		return { target, boxes, shuffle, place: null };
	};

	syncGhost();

	return {
		update(x, y) {
			syncGhost();
			const hit = host.targets().find((target) => isPointInCrossTarget(target, sourceRowsEl.win, x, y)) ?? null;
			if (!hit) {
				clearActive();
				return false;
			}
			const shown = shownRows(hit.rowsEl);
			const stale =
				active?.target.rowsEl === hit.rowsEl &&
				(active.boxes.some((box) => !box.el.isConnected) || (active.boxes.length === 0 && shown.length > 0));
			if (active?.target.rowsEl !== hit.rowsEl || stale) {
				clearActive();
				active = enterTarget(hit);
			} else {
				active.target = hit;
			}
			const scrollRect = hit.scrollEl.getBoundingClientRect();
			const localX = x - scrollRect.left;
			const localY = y - scrollRect.top + hit.scrollEl.scrollTop;
			const over = hitInsertOver(active.boxes, localX, localY);
			const aimed = newItemDropAt(shown, over);
			active.place = aimed?.place ?? null;
			const emptyList = Boolean(aimed && aimed.line === null);
			hit.rowsEl.toggleClass(CROSS_TARGET_CLASS, emptyList);
			active.shuffle.update(aimed && aimed.line !== null ? { line: aimed.line, above: aimed.above } : null);
			return true;
		},
		scrollStep(y) {
			if (!active) return 0;
			const rect = active.target.scrollEl.getBoundingClientRect();
			const visibleBottom = active.target.visibleBottom();
			const bottom = visibleBottom > rect.top ? Math.min(rect.bottom, visibleBottom) : rect.bottom;
			return bottom > rect.top ? edgeStep(y, rect.top, bottom) : 0;
		},
		scrollBy(by) {
			if (!active || by === 0) return false;
			const scrollEl = active.target.scrollEl;
			const before = scrollEl.scrollTop;
			scrollEl.scrollTop += by;
			return scrollEl.scrollTop !== before;
		},
		hasDrop() {
			return active !== null && active.place !== null;
		},
		commit(rows) {
			removeGhost();
			if (!active || !active.place) {
				clearActive();
				return () => {};
			}
			const { target, shuffle, place } = active;
			target.rowsEl.removeClass(CROSS_TARGET_CLASS);
			active = null;
			return shuffle.commit(() => target.dropItems(rows, place));
		},
		clear() {
			removeGhost();
			clearActive();
		},
	};
}
