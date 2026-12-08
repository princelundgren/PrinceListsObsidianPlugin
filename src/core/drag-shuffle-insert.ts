import { gridPosition, inferGalleryMetrics } from './drag-shuffle-gallery';
import { verticalMargins, type DropTarget, type RowShift, type ShuffleBox, type ShufflePlan } from './drag-shuffle';

const EMPTY_PLAN: ShufflePlan = { shifts: [], landing: null, showLine: false, slot: null };
const EMPTY_SECTION_GAP_PX = 8;

/**
 * Computes how existing rows shift to open a landing gap when dragging a new item, text, or heading
 * from the floating "+" button or its speed-dial menu.
 */
export function computeInsertShuffle(
	boxes: readonly ShuffleBox[],
	kind: 'item' | 'text' | 'heading',
	dropTarget: DropTarget | null,
): ShufflePlan {
	if (!dropTarget || boxes.length === 0) return EMPTY_PLAN;
	const anchorIdx = boxes.findIndex((box) => box.line === dropTarget.line);
	if (anchorIdx === -1) return EMPTY_PLAN;
	const gap = dropTarget.above ? anchorIdx : anchorIdx + 1;

	if (boxes.some((box) => box.grid !== null)) {
		return computeGalleryInsertShuffle(boxes, kind, gap);
	}

	const sample = boxes.find((box) => box.kind === kind) ?? boxes[0];
	if (!sample) return EMPTY_PLAN;
	const insertHeight = sample.bottom - sample.top;
	const { marginTop, marginBottom } = verticalMargins(boxes);
	const insertMarginTop = 0;
	const insertMarginBottom = 0;

	let cursorY = (boxes[0] as ShuffleBox).top;
	let placedAny = false;
	let prevMarginBottom = 0;
	let slotTop = cursorY;
	const shifts: RowShift[] = [];

	const placeSlot = (): void => {
		const spacing = placedAny ? Math.max(prevMarginBottom, insertMarginTop) : 0;
		slotTop = cursorY + spacing;
		cursorY = slotTop + insertHeight;
		prevMarginBottom = insertMarginBottom;
		placedAny = true;
	};

	for (let i = 0; i <= boxes.length; i++) {
		if (i === gap) placeSlot();
		if (i === boxes.length) break;
		const box = boxes[i] as ShuffleBox;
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
		landing: null,
		showLine: false,
		slot: { left: sample.left, top: slotTop, width: sample.right - sample.left, height: insertHeight, tile: false },
	};
}

function computeGalleryInsertShuffle(
	boxes: readonly ShuffleBox[],
	kind: 'item' | 'text' | 'heading',
	gap: number,
): ShufflePlan {
	const sampleTile = boxes.find((box) => box.grid !== null);
	if (!sampleTile) return { shifts: [], landing: null, showLine: true, slot: null };

	if (kind !== 'item') {
		const sampleRow = boxes.find((box) => box.kind === kind) ?? boxes.find((box) => box.grid === null);
		const minLeft = Math.min(...boxes.map((box) => box.left));
		const maxRight = Math.max(...boxes.map((box) => box.right));
		const left = sampleRow ? sampleRow.left : minLeft;
		const width = sampleRow ? sampleRow.right - sampleRow.left : maxRight - minLeft;
		const height = sampleRow ? sampleRow.bottom - sampleRow.top : 36;
		const step = height + EMPTY_SECTION_GAP_PX;
		const prev = gap > 0 ? (boxes[gap - 1] as ShuffleBox) : null;
		const next = gap < boxes.length ? (boxes[gap] as ShuffleBox) : null;
		const splitsGrid = prev !== null && next !== null && prev.grid !== null && prev.grid === next.grid;
		if (splitsGrid) {
			const { colLefts, rowStep, tileH } = inferGalleryMetrics(boxes, sampleTile);
			const cols = Math.max(1, colLefts.length);
			const grid = prev.grid;
			let gridEnd = gap;
			while (gridEnd + 1 < boxes.length && (boxes[gridEnd + 1] as ShuffleBox).grid === grid) gridEnd++;
			const trailing = boxes.slice(gap, gridEnd + 1);
			const oldGridBottom = Math.max(...boxes.filter((b) => b.grid === grid).map((b) => b.bottom));
			const slotTop = prev.bottom + EMPTY_SECTION_GAP_PX;
			const afterSlotTop = slotTop + height + EMPTY_SECTION_GAP_PX;
			const shifts: RowShift[] = [];
			for (let k = 0; k < trailing.length; k++) {
				const tile = trailing[k] as ShuffleBox;
				const pos = gridPosition(colLefts, afterSlotTop, rowStep, k);
				const dx = pos.left - tile.left;
				const dy = pos.top - tile.top;
				if (dx !== 0 || dy !== 0) shifts.push({ line: tile.line, dx, dy });
			}
			const trailingRows = Math.ceil(trailing.length / cols);
			const newGridBottom = afterSlotTop + (trailingRows - 1) * rowStep + tileH;
			const tailDelta = newGridBottom - oldGridBottom;
			if (tailDelta !== 0) {
				for (let i = gridEnd + 1; i < boxes.length; i++) {
					shifts.push({ line: (boxes[i] as ShuffleBox).line, dx: 0, dy: tailDelta });
				}
			}
			return {
				shifts,
				landing: null,
				showLine: false,
				slot: { left, top: slotTop, width, height, tile: false },
			};
		}
		const slotTop = prev ? prev.bottom + EMPTY_SECTION_GAP_PX : (boxes[0] as ShuffleBox).top;
		const shifts: RowShift[] = [];
		for (let i = gap; i < boxes.length; i++) {
			shifts.push({ line: (boxes[i] as ShuffleBox).line, dx: 0, dy: step });
		}
		return {
			shifts,
			landing: null,
			showLine: false,
			slot: { left, top: slotTop, width, height, tile: false },
		};
	}

	const { colLefts, rowStep, tileW, tileH } = inferGalleryMetrics(boxes, sampleTile);
	const cols = Math.max(1, colLefts.length);
	const dstGrid = boxes[gap]?.grid ?? (gap > 0 ? boxes[gap - 1]?.grid : null) ?? null;

	if (dstGrid === null) {
		const prev = gap > 0 ? (boxes[gap - 1] as ShuffleBox) : null;
		const slotTop = prev ? prev.bottom + EMPTY_SECTION_GAP_PX : (boxes[0] as ShuffleBox).top;
		const shifts: RowShift[] = [];
		for (let i = gap; i < boxes.length; i++) {
			shifts.push({ line: (boxes[i] as ShuffleBox).line, dx: 0, dy: rowStep });
		}
		return {
			shifts,
			landing: null,
			showLine: false,
			slot: { left: colLefts[0] as number, top: slotTop, width: tileW, height: tileH, tile: true },
		};
	}

	const dstBoxes = boxes.filter((box) => box.grid === dstGrid);
	const dstFirst = boxes.findIndex((box) => box.grid === dstGrid);
	const dstLast = dstFirst + dstBoxes.length - 1;
	const toSlot = Math.max(0, Math.min(dstBoxes.length, gap - dstFirst));
	const dstGridTop = (dstBoxes[0] as ShuffleBox).top;

	const shifts: RowShift[] = [];
	for (let k = toSlot; k < dstBoxes.length; k++) {
		const tile = dstBoxes[k] as ShuffleBox;
		const pos = gridPosition(colLefts, dstGridTop, rowStep, k + 1);
		const dx = pos.left - tile.left;
		const dy = pos.top - tile.top;
		if (dx !== 0 || dy !== 0) shifts.push({ line: tile.line, dx, dy });
	}
	const oldRows = Math.ceil(dstBoxes.length / cols);
	const newRows = Math.ceil((dstBoxes.length + 1) / cols);
	const rowDelta = newRows - oldRows;
	if (rowDelta !== 0) {
		for (let i = dstLast + 1; i < boxes.length; i++) {
			shifts.push({ line: (boxes[i] as ShuffleBox).line, dx: 0, dy: rowDelta * rowStep });
		}
	}
	const pos = gridPosition(colLefts, dstGridTop, rowStep, toSlot);
	return {
		shifts,
		landing: null,
		showLine: false,
		slot: { left: pos.left, top: pos.top, width: tileW, height: tileH, tile: true },
	};
}
