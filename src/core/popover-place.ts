/** A box's edges in window coordinates, as `getBoundingClientRect` gives them. */
export interface Box {
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
	readonly left: number;
}

/** Where a popover goes: its top-left corner, and the height it's cut to, scrolling, or null when it's whole. */
export interface PopoverPlace {
	readonly top: number;
	readonly left: number;
	readonly maxHeight: number | null;
}

/**
 * Places a popover of `size` against `anchor`, inside `bounds`: above the anchor, or below it where
 * only below has room, its `end` edge lined up with the anchor's, and never past the bounds, even
 * where the anchor reaches past them. Where neither side has room it sits over the anchor at the
 * edge of the bounds on the roomier side, cut to their height if it is taller. Across, it moves as
 * far as it takes to stay inside them, starting at their left if it is wider.
 */
export function placePopover(anchor: Box, size: { width: number; height: number }, bounds: Box, end: 'left' | 'right'): PopoverPlace {
	// Where the anchor reaches past the bounds, the popover meets their edge instead.
	const aboveEnd = Math.min(anchor.top, bounds.bottom);
	const belowStart = Math.max(anchor.bottom, bounds.top);
	const above = aboveEnd - bounds.top;
	const below = bounds.bottom - belowStart;
	const across = end === 'right' ? anchor.right - size.width : anchor.left;
	const left = Math.max(bounds.left, Math.min(across, bounds.right - size.width));
	if (size.height <= above) return { top: aboveEnd - size.height, left, maxHeight: null };
	if (size.height <= below) return { top: belowStart, left, maxHeight: null };
	const room = bounds.bottom - bounds.top;
	if (size.height > room) return { top: bounds.top, left, maxHeight: room };
	return { top: above >= below ? bounds.top : bounds.bottom - size.height, left, maxHeight: null };
}
