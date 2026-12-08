import type { DropSlot, RowShift, ShuffleBox, ShufflePlan } from './drag-shuffle';

const EMPTY_PLAN: ShufflePlan = { shifts: [], landing: null, showLine: false, slot: null };
const EMPTY_SECTION_GAP_PX = 8;

interface GalleryMetrics {
	colLefts: number[];
	rowStep: number;
	tileW: number;
	tileH: number;
}

export function inferGalleryMetrics(boxes: readonly ShuffleBox[], sample: ShuffleBox): GalleryMetrics {
	const byGrid = new Map<number, ShuffleBox[]>();
	for (const box of boxes) {
		if (box.grid === null) continue;
		const list = byGrid.get(box.grid) ?? [];
		list.push(box);
		byGrid.set(box.grid, list);
	}

	let colLefts: number[] = [];
	let maxGridCols = 0;
	let knownColGap: number | null = null;
	for (const list of byGrid.values()) {
		const lefts: number[] = [];
		for (const box of list) {
			if (!lefts.some((existing) => Math.abs(existing - box.left) < 4)) lefts.push(box.left);
			if (box.gridCols && box.gridCols > maxGridCols) maxGridCols = box.gridCols;
			if (knownColGap === null && box.gridColGap !== undefined) knownColGap = box.gridColGap;
		}
		if (lefts.length > colLefts.length) colLefts = lefts;
	}
	colLefts.sort((a, b) => a - b);
	if (colLefts.length === 0) colLefts = [sample.left];

	const tileW = sample.right - sample.left;
	const tileH = sample.bottom - sample.top;
	if (maxGridCols > colLefts.length) {
		const colStep =
			colLefts.length >= 2
				? (colLefts[1] as number) - (colLefts[0] as number)
				: tileW + Math.max(0, knownColGap ?? 12);
		const firstLeft = colLefts[0] as number;
		for (let c = colLefts.length; c < maxGridCols; c++) {
			colLefts.push(firstLeft + c * colStep);
		}
	}

	let rowStep = 0;
	for (const list of byGrid.values()) {
		const tops: number[] = [];
		for (const box of list) {
			if (!tops.some((existing) => Math.abs(existing - box.top) < 4)) tops.push(box.top);
		}
		tops.sort((a, b) => a - b);
		if (tops.length >= 2) {
			rowStep = (tops[1] as number) - (tops[0] as number);
			break;
		}
	}
	if (rowStep <= 0) {
		const colGap = colLefts.length >= 2 ? (colLefts[1] as number) - (colLefts[0] as number) - tileW : (knownColGap ?? 12);
		rowStep = tileH + Math.max(0, colGap);
	}
	return { colLefts, rowStep, tileW, tileH };
}

export function gridPosition(colLefts: readonly number[], gridTop: number, rowStep: number, slotIdx: number): { left: number; top: number } {
	const cols = Math.max(1, colLefts.length);
	const col = slotIdx % cols;
	const row = Math.floor(slotIdx / cols);
	return { left: colLefts[col] as number, top: gridTop + row * rowStep };
}

interface VerticalBand {
	startIdx: number;
	endIdx: number;
	boxes: ShuffleBox[];
	top: number;
	bottom: number;
	carried: boolean;
}

function computeGalleryBandShuffle(
	boxes: readonly ShuffleBox[],
	dragged: ShuffleBox,
	carried: ReadonlySet<number>,
	gap: number,
): ShufflePlan {
	const bands: VerticalBand[] = [];
	for (let i = 0; i < boxes.length; ) {
		const box = boxes[i] as ShuffleBox;
		if (box.grid === null) {
			bands.push({
				startIdx: i,
				endIdx: i,
				boxes: [box],
				top: box.top,
				bottom: box.bottom,
				carried: carried.has(box.line),
			});
			i++;
			continue;
		}
		const grid = box.grid;
		const group: ShuffleBox[] = [];
		const startIdx = i;
		let minTop = box.top;
		let maxBottom = box.bottom;
		while (i < boxes.length && (boxes[i] as ShuffleBox).grid === grid) {
			const tile = boxes[i] as ShuffleBox;
			group.push(tile);
			if (tile.top < minTop) minTop = tile.top;
			if (tile.bottom > maxBottom) maxBottom = tile.bottom;
			i++;
		}
		bands.push({
			startIdx,
			endIdx: i - 1,
			boxes: group,
			top: minTop,
			bottom: maxBottom,
			carried: group.every((tile) => carried.has(tile.line)),
		});
	}

	const splitBandIdx = bands.findIndex(
		(band) => !band.carried && band.boxes[0]?.grid !== null && band.startIdx < gap && gap <= band.endIdx,
	);
	const bandGap = bands.findIndex((band) => gap <= band.startIdx);
	const targetBandIdx = splitBandIdx !== -1 ? -1 : bandGap === -1 ? bands.length : bandGap;
	const marginTop = bands.map((band, idx) => (idx === 0 ? 0 : Math.max(0, band.top - (bands[idx - 1] as VerticalBand).bottom)));
	const fullWidthBox =
		dragged.grid !== null
			? (boxes.find((box) => box.grid === null && carried.has(box.line)) ??
				boxes.find((box) => box.grid === null) ??
				null)
			: dragged;
	const minLeft = Math.min(...boxes.map((box) => box.left));
	const maxRight = Math.max(...boxes.map((box) => box.right));
	const slotLeft = fullWidthBox ? fullWidthBox.left : minLeft;
	const slotWidth = fullWidthBox ? fullWidthBox.right - fullWidthBox.left : maxRight - minLeft;
	const liftedHeight = fullWidthBox ? fullWidthBox.bottom - fullWidthBox.top : dragged.bottom - dragged.top;
	const draggedBandIdx = bands.findIndex((band) => band.boxes.includes(dragged));
	const liftedSpacing = draggedBandIdx > 0 ? (marginTop[draggedBandIdx] ?? 0) : EMPTY_SECTION_GAP_PX;

	let cursorY = (bands[0] as VerticalBand).top;
	let placedAny = false;
	let landingTop = dragged.top;
	const shifts: RowShift[] = [];

	const placeLanding = (spacingOverride?: number): void => {
		const spacing = placedAny ? (spacingOverride ?? liftedSpacing) : 0;
		landingTop = cursorY + spacing;
		cursorY = landingTop + liftedHeight;
		placedAny = true;
	};

	const reflowTiles = (tiles: readonly ShuffleBox[], top: number, sample: ShuffleBox): number => {
		const { colLefts, rowStep, tileH } = inferGalleryMetrics(boxes, sample);
		const cols = Math.max(1, colLefts.length);
		for (let k = 0; k < tiles.length; k++) {
			const tile = tiles[k] as ShuffleBox;
			const pos = gridPosition(colLefts, top, rowStep, k);
			const dx = pos.left - tile.left;
			const dy = pos.top - tile.top;
			if (dx !== 0 || dy !== 0) shifts.push({ line: tile.line, dx, dy });
		}
		const rows = Math.max(1, Math.ceil(tiles.length / cols));
		return top + (rows - 1) * rowStep + tileH;
	};

	for (let i = 0; i <= bands.length; i++) {
		if (i === targetBandIdx) placeLanding();
		if (i === bands.length) break;
		const band = bands[i] as VerticalBand;
		if (band.carried) continue;
		const spacing = placedAny ? (marginTop[i] ?? 0) : 0;
		const newTop = cursorY + spacing;
		if (i === splitBandIdx) {
			const leading: ShuffleBox[] = [];
			const trailing: ShuffleBox[] = [];
			for (let j = 0; j < band.boxes.length; j++) {
				const tile = band.boxes[j] as ShuffleBox;
				if (carried.has(tile.line)) continue;
				if (band.startIdx + j < gap) leading.push(tile);
				else trailing.push(tile);
			}
			const sample = band.boxes[0] as ShuffleBox;
			if (leading.length > 0) {
				cursorY = reflowTiles(leading, newTop, sample);
				placedAny = true;
			}
			placeLanding(EMPTY_SECTION_GAP_PX);
			if (trailing.length > 0) {
				cursorY = reflowTiles(trailing, cursorY + EMPTY_SECTION_GAP_PX, sample);
				placedAny = true;
			}
			continue;
		}
		const isPartialGrid = band.boxes[0]?.grid !== null && band.boxes.some((tile) => carried.has(tile.line));
		if (isPartialGrid) {
			const remaining = band.boxes.filter((tile) => !carried.has(tile.line));
			cursorY = reflowTiles(remaining, newTop, band.boxes[0] as ShuffleBox);
			placedAny = true;
			continue;
		}
		const dy = newTop - band.top;
		if (dy !== 0) {
			for (const box of band.boxes) {
				if (!carried.has(box.line)) shifts.push({ line: box.line, dx: 0, dy });
			}
		}
		cursorY = newTop + (band.bottom - band.top);
		placedAny = true;
	}

	return {
		shifts,
		landing: { dx: slotLeft - dragged.left, dy: landingTop - dragged.top },
		showLine: false,
		slot: {
			left: slotLeft,
			top: landingTop,
			width: slotWidth,
			height: liftedHeight,
			tile: false,
		},
	};
}

/**
 * 2D gallery shuffle for single tiles, multi-select tile stacks, headings, and texts.
 * Always computes a landing `DropSlot` rectangle so the grey drop target is shown in gallery mode.
 */
export function computeGalleryShuffle(
	boxes: readonly ShuffleBox[],
	dragged: ShuffleBox,
	carried: ReadonlySet<number>,
	gap: number,
): ShufflePlan {
	const carriesBand = boxes.some((box) => box.grid === null && carried.has(box.line));
	if (dragged.grid === null || carriesBand) {
		return computeGalleryBandShuffle(boxes, dragged, carried, gap);
	}

	const { colLefts, rowStep, tileW, tileH } = inferGalleryMetrics(boxes, dragged);
	const cols = Math.max(1, colLefts.length);
	const dstGrid = boxes[gap]?.grid ?? (gap > 0 ? boxes[gap - 1]?.grid : null) ?? null;

	const shifts: RowShift[] = [];
	let yOffset = 0;
	let landing: { dx: number; dy: number } | null = null;
	let slot: DropSlot | null = null;

	const openEmptySlot = (atIndex: number): void => {
		const prev = atIndex > 0 ? (boxes[atIndex - 1] as ShuffleBox) : null;
		const slotTop = prev ? prev.bottom + yOffset + EMPTY_SECTION_GAP_PX : (boxes[0] as ShuffleBox).top;
		const left = colLefts[0] as number;
		slot = { left, top: slotTop, width: tileW, height: tileH, tile: true };
		landing = { dx: left - dragged.left, dy: slotTop - dragged.top };
		yOffset += rowStep;
	};

	for (let i = 0; i < boxes.length; ) {
		const box = boxes[i] as ShuffleBox;
		if (box.grid === null) {
			if (dstGrid === null && i === gap) openEmptySlot(i);
			if (!carried.has(box.line) && yOffset !== 0) {
				shifts.push({ line: box.line, dx: 0, dy: yOffset });
			}
			i++;
			continue;
		}

		const grid = box.grid;
		const startIdx = i;
		const gridBoxes: ShuffleBox[] = [];
		while (i < boxes.length && (boxes[i] as ShuffleBox).grid === grid) {
			gridBoxes.push(boxes[i] as ShuffleBox);
			i++;
		}

		const hasCarried = gridBoxes.some((tile) => carried.has(tile.line));
		const isDst = grid === dstGrid;
		if (!hasCarried && !isDst) {
			if (yOffset !== 0) {
				for (const tile of gridBoxes) shifts.push({ line: tile.line, dx: 0, dy: yOffset });
			}
			continue;
		}

		const kept: ShuffleBox[] = [];
		let toSlot = 0;
		for (let k = 0; k < gridBoxes.length; k++) {
			const tile = gridBoxes[k] as ShuffleBox;
			if (carried.has(tile.line)) continue;
			if (startIdx + k < gap) toSlot++;
			kept.push(tile);
		}

		const gridTop = (gridBoxes[0] as ShuffleBox).top + yOffset;
		if (isDst) {
			for (let k = 0; k < kept.length; k++) {
				const tile = kept[k] as ShuffleBox;
				const slotIdx = k < toSlot ? k : k + 1;
				const pos = gridPosition(colLefts, gridTop, rowStep, slotIdx);
				const dx = pos.left - tile.left;
				const dy = pos.top - tile.top;
				if (dx !== 0 || dy !== 0) shifts.push({ line: tile.line, dx, dy });
			}
			const pos = gridPosition(colLefts, gridTop, rowStep, toSlot);
			landing = { dx: pos.left - dragged.left, dy: pos.top - dragged.top };
			slot = { left: pos.left, top: pos.top, width: tileW, height: tileH, tile: true };
		} else {
			for (let k = 0; k < kept.length; k++) {
				const tile = kept[k] as ShuffleBox;
				const pos = gridPosition(colLefts, gridTop, rowStep, k);
				const dx = pos.left - tile.left;
				const dy = pos.top - tile.top;
				if (dx !== 0 || dy !== 0) shifts.push({ line: tile.line, dx, dy });
			}
		}

		const oldRows = Math.ceil(gridBoxes.length / cols);
		const newCount = isDst ? kept.length + 1 : kept.length;
		const newRows = newCount === 0 ? 0 : Math.ceil(newCount / cols);
		yOffset += (newRows - oldRows) * rowStep;
	}

	if (dstGrid === null && gap === boxes.length) openEmptySlot(boxes.length);
	if (!slot) return EMPTY_PLAN;
	return { shifts, landing, showLine: false, slot };
}

/**
 * Compacts non-carried gallery hit-boxes into their shifted 2D grid coordinates during a
 * multi-select drag, keeping a single slot for `draggedLine` so hit boundaries align with
 * what the user sees on screen.
 */
export function hitGalleryBoxes<T extends ShuffleBox>(
	boxes: readonly T[],
	draggedLine: number,
	carried: ReadonlySet<number>,
): T[] {
	const dragged = boxes.find((box) => box.line === draggedLine);
	const sampleTile = (dragged && dragged.grid !== null ? dragged : null) ?? boxes.find((box) => box.grid !== null);
	if (!sampleTile) return boxes.filter((box) => !carried.has(box.line));

	const carriesBand = boxes.some((box) => box.grid === null && carried.has(box.line));
	if (carriesBand || dragged?.grid === null) {
		return hitGalleryBands(boxes, draggedLine, carried);
	}

	const { colLefts, rowStep, tileW, tileH } = inferGalleryMetrics(boxes, sampleTile);
	const cols = Math.max(1, colLefts.length);
	const draggedGrid = dragged?.grid ?? null;
	const result: T[] = [];
	let yOffset = 0;

	for (let i = 0; i < boxes.length; ) {
		const box = boxes[i] as T;
		if (box.grid === null) {
			if (!carried.has(box.line)) {
				result.push(yOffset === 0 ? box : { ...box, top: box.top + yOffset, bottom: box.bottom + yOffset });
			}
			i++;
			continue;
		}
		const grid = box.grid;
		const gridBoxes: T[] = [];
		while (i < boxes.length && (boxes[i] as T).grid === grid) {
			gridBoxes.push(boxes[i] as T);
			i++;
		}
		const hasCarried = gridBoxes.some((tile) => carried.has(tile.line));
		if (!hasCarried) {
			for (const tile of gridBoxes) {
				result.push(yOffset === 0 ? tile : { ...tile, top: tile.top + yOffset, bottom: tile.bottom + yOffset });
			}
			continue;
		}

		const kept: T[] = [];
		let draggedSlot = -1;
		for (const tile of gridBoxes) {
			if (tile.line === draggedLine) {
				draggedSlot = kept.length;
				continue;
			}
			if (!carried.has(tile.line)) kept.push(tile);
		}
		const isDraggedGrid = grid === draggedGrid && draggedSlot >= 0;
		const gridTop = (gridBoxes[0] as T).top + yOffset;
		for (let k = 0; k < kept.length; k++) {
			const tile = kept[k] as T;
			const slotIdx = isDraggedGrid && k >= draggedSlot ? k + 1 : k;
			const pos = gridPosition(colLefts, gridTop, rowStep, slotIdx);
			result.push({ ...tile, left: pos.left, right: pos.left + tileW, top: pos.top, bottom: pos.top + tileH });
		}
		const oldRows = Math.ceil(gridBoxes.length / cols);
		const newCount = isDraggedGrid ? kept.length + 1 : kept.length;
		const newRows = newCount === 0 ? 0 : Math.ceil(newCount / cols);
		yOffset += (newRows - oldRows) * rowStep;
	}
	return result;
}

function hitGalleryBands<T extends ShuffleBox>(
	boxes: readonly T[],
	draggedLine: number,
	carried: ReadonlySet<number>,
): T[] {
	interface TypedBand {
		boxes: T[];
		top: number;
		bottom: number;
		carried: boolean;
		isDragged: boolean;
	}
	const bands: TypedBand[] = [];
	for (let i = 0; i < boxes.length; ) {
		const box = boxes[i] as T;
		if (box.grid === null) {
			bands.push({
				boxes: [box],
				top: box.top,
				bottom: box.bottom,
				carried: carried.has(box.line),
				isDragged: box.line === draggedLine,
			});
			i++;
			continue;
		}
		const grid = box.grid;
		const group: T[] = [];
		let minTop = box.top;
		let maxBottom = box.bottom;
		while (i < boxes.length && (boxes[i] as T).grid === grid) {
			const tile = boxes[i] as T;
			group.push(tile);
			if (tile.top < minTop) minTop = tile.top;
			if (tile.bottom > maxBottom) maxBottom = tile.bottom;
			i++;
		}
		bands.push({
			boxes: group,
			top: minTop,
			bottom: maxBottom,
			carried: group.every((tile) => carried.has(tile.line)),
			isDragged: group.some((tile) => tile.line === draggedLine),
		});
	}
	if (bands.length === 0) return [];
	const sampleTile = boxes.find((box) => box.grid !== null);
	const metrics = sampleTile ? inferGalleryMetrics(boxes, sampleTile) : null;
	const fullWidthBox =
		boxes.find((box) => box.grid === null && carried.has(box.line)) ??
		boxes.find((box) => box.line === draggedLine);
	const marginTop = bands.map((band, idx) => (idx === 0 ? 0 : Math.max(0, band.top - (bands[idx - 1] as TypedBand).bottom)));
	let cursorY = (bands[0] as TypedBand).top;
	let placedAny = false;
	const result: T[] = [];
	const pushGrid = (tiles: readonly T[], top: number): number => {
		const m = metrics!;
		const cols = Math.max(1, m.colLefts.length);
		for (let k = 0; k < tiles.length; k++) {
			const tile = tiles[k] as T;
			const pos = gridPosition(m.colLefts, top, m.rowStep, k);
			result.push({
				...tile,
				left: pos.left,
				right: pos.left + m.tileW,
				top: pos.top,
				bottom: pos.top + m.tileH,
			});
		}
		const rows = Math.max(1, Math.ceil(tiles.length / cols));
		return top + (rows - 1) * m.rowStep + m.tileH;
	};
	for (let i = 0; i < bands.length; i++) {
		const band = bands[i] as TypedBand;
		if (band.carried && !band.isDragged) continue;
		const spacing = placedAny ? (marginTop[i] ?? 0) : 0;
		const newTop = cursorY + spacing;
		if (band.carried) {
			const slotHeight =
				band.boxes[0]?.grid !== null && fullWidthBox
					? fullWidthBox.bottom - fullWidthBox.top
					: band.bottom - band.top;
			cursorY = newTop + slotHeight;
			placedAny = true;
			continue;
		}
		if (band.boxes[0]?.grid !== null && band.boxes.some((tile) => carried.has(tile.line)) && metrics) {
			if (band.isDragged && fullWidthBox) {
				const draggedIdx = band.boxes.findIndex((tile) => tile.line === draggedLine);
				const leading = band.boxes.slice(0, draggedIdx).filter((tile) => !carried.has(tile.line));
				const trailing = band.boxes.slice(draggedIdx + 1).filter((tile) => !carried.has(tile.line));
				let y = newTop;
				if (leading.length > 0) y = pushGrid(leading, y) + EMPTY_SECTION_GAP_PX;
				y += fullWidthBox.bottom - fullWidthBox.top;
				if (trailing.length > 0) y = pushGrid(trailing, y + EMPTY_SECTION_GAP_PX);
				cursorY = y;
				placedAny = true;
				continue;
			}
			const remaining = band.boxes.filter((tile) => !carried.has(tile.line));
			cursorY = pushGrid(remaining, newTop);
			placedAny = true;
			continue;
		}
		const dy = newTop - band.top;
		for (const box of band.boxes) {
			if (!carried.has(box.line)) {
				result.push(dy === 0 ? box : { ...box, top: box.top + dy, bottom: box.bottom + dy });
			}
		}
		cursorY = newTop + (band.bottom - band.top);
		placedAny = true;
	}
	return result;
}
