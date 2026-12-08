import { computeGalleryShuffle, hitGalleryBoxes } from './drag-shuffle-gallery';
import type { ShownRow } from './drop';

export { computeInsertShuffle } from './drag-shuffle-insert';

/** A shown element's layout box at the start of a drag, in scroller content coordinates. */
export interface ShuffleBox {
	line: number;
	kind: ShownRow['kind'];
	left: number;
	right: number;
	top: number;
	bottom: number;
	/** True for gallery tiles (2D grid), false for full-width vertical rows. */
	horizontal: boolean;
	/** Identifies which contiguous gallery grid a tile belongs to, or null for vertical rows. */
	grid: number | null;
	/** Resolved CSS Grid column count for this tile's grid container, when available. */
	gridCols?: number;
	/** Resolved CSS Grid column gap in pixels for this tile's grid container, when available. */
	gridColGap?: number;
}

/** Where the drop aims among the shown rows: directly above or below `line`. */
export interface DropTarget {
	line: number;
	above: boolean;
}

/** Visual translation to apply to a non-carried row during a live drag shuffle. */
export interface RowShift {
	line: number;
	dx: number;
	dy: number;
}

/** Visual landing-slot highlight box in scroller content coordinates. */
export interface DropSlot {
	left: number;
	top: number;
	width: number;
	height: number;
	tile: boolean;
}

/** Result of computing how non-carried rows shift to open the landing gap. */
export interface ShufflePlan {
	shifts: RowShift[];
	/** Translation from the lifted row's original rect to its landing slot, or null when unmoved/line-only. */
	landing: { dx: number; dy: number } | null;
	/** True when the layout can't open a clean gap and should show the drop line instead. */
	showLine: boolean;
	/** Optional landing-slot rectangle to highlight in the opened gap. */
	slot?: DropSlot | null;
}

const EMPTY_PLAN: ShufflePlan = { shifts: [], landing: null, showLine: false, slot: null };

/**
 * Every shown line carried by a drag starting on `draggedLine`: itself, any other selected lines in
 * `others`, and for any heading among them, every shown row in its section until the next heading.
 */
export function carriedLinesFor(
	shown: readonly ShownRow[],
	draggedLine: number,
	draggedKind: ShownRow['kind'],
	others: readonly number[] | null,
): number[] {
	const direct = new Set<number>([draggedLine, ...(others ?? [])]);
	const carried = new Set<number>();
	let inCarriedSection = false;
	for (const row of shown) {
		if (row.kind === 'heading') {
			inCarriedSection = direct.has(row.line);
			if (inCarriedSection) carried.add(row.line);
			continue;
		}
		if (inCarriedSection || direct.has(row.line)) carried.add(row.line);
	}
	if (carried.size === 0 && draggedKind) carried.add(draggedLine);
	return [...carried];
}

/**
 * Builds the hit-test boxes for a multi-selection drag: removes carried lines so `groupDropAt` never
 * aims at a moving row (which returns null), and compacts vertical coordinates around the lifted
 * row's single-slot height so hit boundaries match the visually shifted rows.
 */
export function hitBoxesFor<T extends ShuffleBox>(
	boxes: readonly T[],
	draggedLine: number,
	carriedLines: readonly number[],
): T[] {
	const carried = new Set(carriedLines);
	carried.add(draggedLine);
	if (carried.size <= 1 || boxes.length === 0) return [...boxes];
	if (boxes.some((box) => box.grid !== null)) {
		return hitGalleryBoxes(boxes, draggedLine, carried);
	}
	const { marginTop, marginBottom } = verticalMargins(boxes);
	let cursorY = (boxes[0] as T).top;
	let placedAny = false;
	let prevMarginBottom = 0;
	const result: T[] = [];
	for (let i = 0; i < boxes.length; i++) {
		const box = boxes[i] as T;
		if (carried.has(box.line) && box.line !== draggedLine) continue;
		const spacing = placedAny ? Math.max(prevMarginBottom, marginTop[i] ?? 0) : 0;
		const newTop = cursorY + spacing;
		const height = box.bottom - box.top;
		if (!carried.has(box.line)) {
			result.push({ ...box, top: newTop, bottom: newTop + height });
		}
		cursorY = newTop + height;
		prevMarginBottom = marginBottom[i] ?? 0;
		placedAny = true;
	}
	return result;
}

/**
 * Computes how every non-carried row translates so the dragged item's original slot closes and a
 * matching gap opens at `dropTarget`.
 */
export function computeShuffle(
	boxes: readonly ShuffleBox[],
	draggedLine: number,
	carriedLines: readonly number[],
	dropTarget: DropTarget | null,
): ShufflePlan {
	if (!dropTarget || boxes.length === 0) return EMPTY_PLAN;
	const draggedIdx = boxes.findIndex((box) => box.line === draggedLine);
	const anchorIdx = boxes.findIndex((box) => box.line === dropTarget.line);
	if (draggedIdx === -1 || anchorIdx === -1) return EMPTY_PLAN;

	const dragged = boxes[draggedIdx] as ShuffleBox;
	const carried = new Set(carriedLines);
	carried.add(draggedLine);
	const gap = dropTarget.above ? anchorIdx : anchorIdx + 1;

	if (boxes.some((box) => box.grid !== null)) {
		return computeGalleryShuffle(boxes, dragged, carried, gap);
	}
	return computeVerticalShuffle(boxes, dragged, carried, gap);
}

export function hasBlockMargins(kind: ShownRow['kind']): boolean {
	return kind === 'heading' || kind === 'untouched';
}

export function verticalMargins(boxes: readonly ShuffleBox[]): { marginTop: number[]; marginBottom: number[] } {
	const marginTop = boxes.map((box, i) => {
		if (i === 0) return 0;
		const prev = boxes[i - 1] as ShuffleBox;
		const space = Math.max(0, box.top - prev.bottom);
		if (hasBlockMargins(box.kind)) return space;
		// A gap after a heading or untouched block belongs to that block's margin-bottom, not the item below it.
		return hasBlockMargins(prev.kind) ? 0 : space;
	});
	const marginBottom = boxes.map((box, i) => {
		if (!hasBlockMargins(box.kind) || i + 1 >= boxes.length) return 0;
		const next = boxes[i + 1] as ShuffleBox;
		if (hasBlockMargins(next.kind)) return 0;
		return Math.max(0, next.top - box.bottom);
	});
	return { marginTop, marginBottom };
}

function computeVerticalShuffle(
	boxes: readonly ShuffleBox[],
	dragged: ShuffleBox,
	carried: ReadonlySet<number>,
	gap: number,
): ShufflePlan {
	const liftedHeight = dragged.bottom - dragged.top;
	const { marginTop, marginBottom } = verticalMargins(boxes);
	const draggedIdx = boxes.indexOf(dragged);
	const liftedMarginTop = draggedIdx >= 0 ? (marginTop[draggedIdx] ?? 0) : 0;
	const liftedMarginBottom = draggedIdx >= 0 ? (marginBottom[draggedIdx] ?? 0) : 0;

	let cursorY = (boxes[0] as ShuffleBox).top;
	let placedAny = false;
	let prevMarginBottom = 0;
	let landingTop = dragged.top;
	const shifts: RowShift[] = [];

	const placeLanding = (): void => {
		const spacing = placedAny ? Math.max(prevMarginBottom, liftedMarginTop) : 0;
		landingTop = cursorY + spacing;
		cursorY = landingTop + liftedHeight;
		prevMarginBottom = liftedMarginBottom;
		placedAny = true;
	};

	for (let i = 0; i <= boxes.length; i++) {
		if (i === gap) placeLanding();
		if (i === boxes.length) break;
		const box = boxes[i] as ShuffleBox;
		if (carried.has(box.line)) continue;
		const spacing = placedAny ? Math.max(prevMarginBottom, marginTop[i] ?? 0) : 0;
		const newTop = cursorY + spacing;
		const dy = newTop - box.top;
		if (dy !== 0) shifts.push({ line: box.line, dx: 0, dy });
		cursorY = newTop + (box.bottom - box.top);
		prevMarginBottom = marginBottom[i] ?? 0;
		placedAny = true;
	}

	return {
		shifts,
		landing: { dx: 0, dy: landingTop - dragged.top },
		showLine: false,
		slot: {
			left: dragged.left,
			top: landingTop,
			width: dragged.right - dragged.left,
			height: liftedHeight,
			tile: false,
		},
	};
}
