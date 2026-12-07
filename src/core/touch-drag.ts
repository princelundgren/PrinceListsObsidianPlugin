// Close to Obsidian's own hold on iOS, whose haptic comes with it (spec, "Touch on mobile").
export const HOLD_MS = 800;
export const MOVE_TOLERANCE_PX = 5;
export const EDGE_ZONE_PX = 56;
export const EDGE_STEP_MAX_PX = 12;

/** Where a pointer was pressed or is now, in the page's pixels. */
export interface PointerMark {
	x: number;
	y: number;
}

/** Whether `point` is within `MOVE_TOLERANCE_PX` of where `press` began, by distance. */
export function isInPlace(press: PointerMark, point: PointerMark): boolean {
	return Math.hypot(point.x - press.x, point.y - press.y) <= MOVE_TOLERANCE_PX;
}

/** A shown row's, heading's or untouched block's first line and vertical extent in the scroller's content coordinates. */
export interface RowBox {
	line: number;
	top: number;
	bottom: number;
}

/** A shown element's 2D box in scroller content coordinates, for gallery grid touch dragging. */
export interface GridBox extends RowBox {
	left: number;
	right: number;
	/** True for gallery tiles (aimed left/right), false for full-width headings/texts (aimed above/below). */
	horizontal: boolean;
}

// The first box ending below `y`, and whether `y` is past its middle. Past every box, below the last
// one. The result is what `dropAt` takes as `over`.
export function overRow(boxes: readonly RowBox[], y: number): { line: number; below: boolean } | null {
	const last = boxes[boxes.length - 1];
	if (!last) return null;
	const box = boxes.find((candidate) => candidate.bottom > y);
	if (!box) return { line: last.line, below: true };
	return { line: box.line, below: y > (box.top + box.bottom) / 2 };
}

/**
 * 2D hit-test for gallery touch dragging: aims left/right on tiles and above/below on full-width
 * headings/texts, falling back to the nearest tile in the visual row when over a gap or partial row.
 */
export function overGrid(boxes: readonly GridBox[], x: number, y: number): { line: number; below: boolean } | null {
	const last = boxes[boxes.length - 1];
	if (!last) return null;
	const exact = boxes.find((b) => y >= b.top && y <= b.bottom && x >= b.left && x <= b.right);
	if (exact) return aimBox(exact, x, y);
	const rowStart = boxes.find((b) => b.bottom > y);
	if (!rowStart) return { line: last.line, below: true };
	const rowBoxes = boxes.filter((b) => b.top < rowStart.bottom && b.bottom > rowStart.top);
	let best = rowStart;
	let bestDist = horizontalDistance(rowStart, x);
	for (const candidate of rowBoxes) {
		const dist = horizontalDistance(candidate, x);
		if (dist < bestDist) {
			best = candidate;
			bestDist = dist;
		}
	}
	return aimBox(best, x, y);
}

function horizontalDistance(box: GridBox, x: number): number {
	if (x < box.left) return box.left - x;
	if (x > box.right) return x - box.right;
	return 0;
}

function aimBox(box: GridBox, x: number, y: number): { line: number; below: boolean } {
	const below = box.horizontal ? x > (box.left + box.right) / 2 : y > (box.top + box.bottom) / 2;
	return { line: box.line, below };
}

// How far to scroll this frame for a finger at viewport `y`: negative in the top zone, positive in the
// bottom one, growing linearly from the zone's inner edge to the edge.
export function edgeStep(y: number, top: number, bottom: number): number {
	const intoTop = top + EDGE_ZONE_PX - y;
	if (intoTop > 0) return -scaled(intoTop);
	const intoBottom = y - (bottom - EDGE_ZONE_PX);
	return intoBottom > 0 ? scaled(intoBottom) : 0;
}

function scaled(depth: number): number {
	return (Math.min(depth, EDGE_ZONE_PX) / EDGE_ZONE_PX) * EDGE_STEP_MAX_PX;
}
