import type { GroupPlace } from './group-actions';
import type { HeadingPlace, ItemPlace } from './list-actions';
import type { TextPlace } from './text-actions';

/** A row or heading the view shows, by its first line. Hidden rows aren't shown. */
export interface ShownRow {
	line: number;
	kind: 'heading' | 'item' | 'untouched' | 'text';
}

/** Where a dragged item goes, and the row or heading the drop line shows under, or above when `above`. */
export interface Drop {
	place: ItemPlace;
	line: number;
	above: boolean;
}

// The drop for the pointer over the shown row or heading on `over.line`: below it in its lower half,
// above it otherwise. `shown` is in the order the view shows it. null when the item would stay where
// it shows, or when the line or the item isn't shown.
export function dropAt(shown: readonly ShownRow[], dragged: number, over: { line: number; below: boolean }): Drop | null {
	const at = shown.findIndex((row) => row.line === over.line);
	const from = shown.findIndex((row) => row.kind === 'item' && row.line === dragged);
	if (at === -1 || from === -1) return null;
	const drop = dropAbove(shown, over.below ? at + 1 : at);
	const here = dropAbove(shown, from);
	const stays = (drop.line === dragged && !drop.above) || (drop.line === here.line && drop.above === here.above);
	return stays ? null : drop;
}

/** A new item's drop: as a dragged item's, or first in a list that shows no rows, with no drop line. */
export type NewItemDrop = Drop | { place: 'first'; line: null; above: true };

/**
 * Where an item dragged from the floating "+" goes, over the shown row on `over.line` as dropAt reads
 * it, placed as a dragged item is. A new item has no place to stay in, so every gap aims. A list that
 * shows no rows takes it first, wherever it's dropped. null when `over` isn't a shown row.
 */
export function newItemDropAt(shown: readonly ShownRow[], over: { line: number; below: boolean } | null): NewItemDrop | null {
	if (shown.length === 0) return { place: 'first', line: null, above: true };
	const at = over ? shown.findIndex((row) => row.line === over.line) : -1;
	return over && at !== -1 ? dropAbove(shown, over.below ? at + 1 : at) : null;
}

/**
 * Where a new text dragged from the "+" speed-dial goes, over the shown row on `over.line`.
 * null when the list has no rows, `over` isn't shown, or above the first item before any heading.
 */
export function newTextDropAt(shown: readonly ShownRow[], over: { line: number; below: boolean } | null): TextDrop | null {
	if (shown.length === 0 || !over) return null;
	const at = shown.findIndex((row) => row.line === over.line);
	return at === -1 ? null : textDropAbove(shown, over.below ? at + 1 : at);
}

/** A new heading's drop: a place in the list and the drop line's row, or at 'top' in an empty list. */
export type NewHeadingDrop = { place: HeadingPlace; line: number; above: boolean } | { place: 'top'; line: null; above: true };

/**
 * Where a new heading dragged from the "+" speed-dial goes, over the shown row on `over.line`.
 * Goes at 'top' in a list with no shown rows, 'first' above the first row, after an item or text,
 * under an expanded heading, or afterSection below a heading with no shown rows under it.
 */
export function newHeadingDropAt(shown: readonly ShownRow[], over: { line: number; below: boolean } | null): NewHeadingDrop | null {
	if (shown.length === 0) return { place: 'top', line: null, above: true };
	const at = over ? shown.findIndex((row) => row.line === over.line) : -1;
	if (!over || at === -1) return null;
	const gap = over.below ? at + 1 : at;
	for (let i = gap - 1; i >= 0; i--) {
		const row = shown[i] as ShownRow;
		if (row.kind === 'item') return { place: { afterItem: row.line }, line: row.line, above: false };
		if (row.kind === 'text') return { place: { afterText: row.line }, line: row.line, above: false };
		if (row.kind === 'heading') {
			const next = shown.slice(gap).find((below) => below.kind !== 'untouched');
			const place: HeadingPlace = !next || next.kind === 'heading' ? { afterSection: row.line } : { underHeading: row.line };
			return { place, line: row.line, above: false };
		}
	}
	const first = shown[0] as ShownRow;
	return { place: first.kind === 'heading' ? 'top' : 'first', line: first.line, above: true };
}

/** A dragged item's move: the title line it's on, and where it goes. */
export interface ItemMove {
	from: number;
	to: ItemPlace;
}

/**
 * The move for a drop aimed with the rows as drawn, `dragged` and `place` both on drawn lines, in the
 * lines as they are now: `now[i]` is `drawn[i]`'s line now, or null once it's gone. A row that's gone
 * counts as never drawn, so a place after it goes where dropAt would have put it without that row.
 * null when the dragged row went, or the dragged row or the place's row isn't drawn.
 */
export function moveFromDrawn(
	drawn: readonly ShownRow[],
	now: readonly (number | null)[],
	dragged: number,
	place: ItemPlace,
): ItemMove | null {
	const drawnAt = (line: number) => drawn.findIndex((row) => row.line === line);
	const from = now[drawnAt(dragged)];
	if (from === null || from === undefined) return null;
	if (place === 'first') return { from, to: place };
	if ('afterText' in place || 'beforeText' in place) {
		// Mapped straight to the text's line now. The path below reads the place again from the rows
		// above the drop, which would turn a beforeText place into an afterText one.
		const text = now[drawnAt('afterText' in place ? place.afterText : place.beforeText)];
		if (text === null || text === undefined) return null;
		return { from, to: 'afterText' in place ? { afterText: text } : { beforeText: text } };
	}
	const at = drawnAt('after' in place ? place.after : place.firstUnder);
	if (at === -1) return null;
	const kept = drawn.slice(0, at + 1).flatMap((row, i) => {
		const line = now[i];
		return line === null || line === undefined ? [] : [{ ...row, line }];
	});
	return { from, to: kept.length === 0 ? 'first' : dropAbove(kept, kept.length).place };
}

/** Where a dragged text goes, and the row the drop line shows under. */
export interface TextDrop {
	place: TextPlace;
	line: number;
	above: boolean;
}

/**
 * The drop for the pointer over the shown row on `over.line` while the text on `dragged` is dragged,
 * read without it: after the nearest item or text above the gap, or directly under the nearest
 * heading, past untouched rows, which a move never moves. null where the text would stay, over the
 * text itself, or above the first item before any heading, where a paragraph joins the list note.
 */
export function textDropAt(shown: readonly ShownRow[], dragged: number, over: { line: number; below: boolean }): TextDrop | null {
	const from = shown.findIndex((row) => row.kind === 'text' && row.line === dragged);
	const kept = shown.filter((_, i) => i !== from);
	const at = kept.findIndex((row) => row.line === over.line);
	if (from === -1 || at === -1) return null;
	const drop = textDropAbove(kept, over.below ? at + 1 : at);
	const here = textDropAbove(kept, from);
	return drop && drop.line !== here?.line ? drop : null;
}

function textDropAbove(shown: readonly ShownRow[], gap: number): TextDrop | null {
	const row = shown
		.slice(0, gap)
		.reverse()
		.find((above) => above.kind !== 'untouched');
	if (!row) return null;
	const place = row.kind === 'item' ? { afterItem: row.line } : row.kind === 'text' ? { afterText: row.line } : { underHeading: row.line };
	return { place, line: row.line, above: false };
}

/** Where a dragged section goes: before the heading on `before`, or to the end when null. */
export interface SectionDrop {
	before: number | null;
	line: number;
	above: boolean;
}

// The drop for a dragged heading, over the shown row on `over.line` as dropAt reads it. The section
// goes before the first heading shown at or after the gap, so never above the items before the first
// heading, or to the end, with the drop line under the last row. null when it would stay where it is.
export function sectionDropAt(shown: readonly ShownRow[], dragged: number, over: { line: number; below: boolean }): SectionDrop | null {
	const at = shown.findIndex((row) => row.line === over.line);
	const from = shown.findIndex((row) => row.kind === 'heading' && row.line === dragged);
	if (at === -1 || from === -1) return null;
	const headingFrom = (gap: number) => shown.slice(gap).find((row) => row.kind === 'heading') ?? null;
	const before = headingFrom(over.below ? at + 1 : at);
	const next = headingFrom(from + 1);
	if (before?.line === dragged || before?.line === next?.line) return null;
	if (before) return { before: before.line, line: before.line, above: true };
	return { before: null, line: (shown[shown.length - 1] as ShownRow).line, above: false };
}

/** Where a dragged selection goes, and the row the drop line shows under, or above when `above`. */
export interface GroupDrop {
	place: GroupPlace;
	line: number;
	above: boolean;
}

/**
 * The drop for the pointer over the shown row on `over.line` while the rows on `moving` are dragged,
 * read without the moving rows. A selection with a heading goes as sections, before the first heading
 * shown at or after the gap, or to the end under the last row; any other goes as items, as dropAt
 * places one. A drop that would change nothing still aims. null when the line isn't shown or is moving.
 */
export function groupDropAt(shown: readonly ShownRow[], moving: readonly number[], over: { line: number; below: boolean }): GroupDrop | null {
	const kept = shown.filter((row) => !moving.includes(row.line));
	const at = kept.findIndex((row) => row.line === over.line);
	if (at === -1) return null;
	const gap = over.below ? at + 1 : at;
	if (!shown.some((row) => row.kind === 'heading' && moving.includes(row.line))) return dropAbove(kept, gap);
	const before = kept.slice(gap).find((row) => row.kind === 'heading');
	if (before) return { place: { beforeSection: before.line }, line: before.line, above: true };
	return { place: { beforeSection: null }, line: (kept[kept.length - 1] as ShownRow).line, above: false };
}

// The drop for the gap before shown[gap]: after the nearest item or text above it, or under the
// nearest heading, above its first text when that comes before any item. A move never moves an
// untouched block, so an untouched row between doesn't count.
function dropAbove(shown: readonly ShownRow[], gap: number): Drop {
	for (let i = gap - 1; i >= 0; i--) {
		const row = shown[i] as ShownRow;
		if (row.kind === 'item') return { place: { after: row.line }, line: row.line, above: false };
		if (row.kind === 'text') return { place: { afterText: row.line }, line: row.line, above: false };
		if (row.kind === 'heading') {
			const next = shown.slice(gap).find((below) => below.kind !== 'untouched');
			const place = next?.kind === 'text' ? { beforeText: next.line } : { firstUnder: row.line };
			return { place, line: row.line, above: false };
		}
	}
	return { place: 'first', line: (shown[0] as ShownRow).line, above: true };
}
