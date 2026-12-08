import { dropAt, groupDropAt, sectionDropAt, textDropAt, type Drop, type GroupDrop, type SectionDrop, type ShownRow, type TextDrop } from './drop';

/** A keyboard step's drop, matching `RowDrop` in the view. */
export type KeyboardDrop =
	| { item: Drop }
	| { section: SectionDrop }
	| { text: TextDrop }
	| { group: GroupDrop; rows: readonly number[] };

/**
 * Finds the nearest valid move one shown step up (-1) or down (1) for the active row or selection.
 * Reuses the drag-drop planners so items, text blocks, sections and selections follow identical rules.
 */
export function keyboardStepDrop(
	shown: readonly ShownRow[],
	activeLine: number,
	selectedLines: readonly number[],
	direction: -1 | 1,
): KeyboardDrop | null {
	const activeIndex = shown.findIndex((row) => row.line === activeLine);
	if (activeIndex === -1) return null;
	if (selectedLines.length > 0 && selectedLines.includes(activeLine)) {
		return stepGroup(shown, selectedLines, direction);
	}
	const row = shown[activeIndex] as ShownRow;
	if (row.kind === 'untouched') return null;
	const below = direction === 1;
	for (let i = activeIndex + direction; i >= 0 && i < shown.length; i += direction) {
		const target = shown[i] as ShownRow;
		const over = { line: target.line, below };
		if (row.kind === 'heading') {
			const section = sectionDropAt(shown, activeLine, over);
			if (section) return { section };
		} else if (row.kind === 'text') {
			const text = textDropAt(shown, activeLine, over);
			if (text) return { text };
		} else {
			const item = dropAt(shown, activeLine, over);
			if (item) return { item };
		}
	}
	return null;
}

function stepGroup(shown: readonly ShownRow[], selectedLines: readonly number[], direction: -1 | 1): KeyboardDrop | null {
	const selectedSet = new Set(selectedLines);
	const indices = shown.flatMap((row, i) => (selectedSet.has(row.line) ? [i] : []));
	if (indices.length === 0) return null;
	const headingIndices = indices.filter((i) => shown[i]?.kind === 'heading');
	const hasHeading = headingIndices.length > 0;
	const anchorIndices = hasHeading ? headingIndices : indices;
	const firstIdx = anchorIndices[0] as number;
	const lastIdx = anchorIndices[anchorIndices.length - 1] as number;
	const currentNextHeading = hasHeading
		? (shown.slice(lastIdx + 1).find((r) => r.kind === 'heading' && !selectedSet.has(r.line))?.line ?? null)
		: undefined;
	const start = direction === -1 ? firstIdx - 1 : lastIdx + 1;
	const below = direction === 1;
	for (let i = start; i >= 0 && i < shown.length; i += direction) {
		const target = shown[i] as ShownRow;
		if (target.kind === 'untouched') continue;
		if (hasHeading && target.kind !== 'heading') continue;
		const group = groupDropAt(shown, selectedLines, { line: target.line, below });
		if (!group) continue;
		if (hasHeading && typeof group.place === 'object' && 'beforeSection' in group.place && group.place.beforeSection === currentNextHeading) continue;
		return { group, rows: [...selectedLines] };
	}
	return null;
}
