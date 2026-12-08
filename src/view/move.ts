import { Notice } from 'obsidian';
import { dropAt, groupDropAt, sectionDropAt, textDropAt, type Drop, type GroupDrop, type SectionDrop, type ShownRow, type TextDrop } from '../core/drop';
import type { TrackedLine } from '../core/editing';
import { groupCount, landingHeading, planGroupMove, type GroupPlace } from '../core/group-actions';
import { countPhrase } from '../core/group-edits';
import { itemPlaceAt, itemPlaceLine, planItemMove, planSectionMove, type ItemPlace } from '../core/list-actions';
import { placeAnchor, placeOn, planTextMove, type TextPlace } from '../core/text-actions';
import { contentStartLine } from '../obsidian/marker';
import { followPlace } from './add-button';
import { expandLanded, landingHeadingFor } from './collapse';
import { GALLERY_TILE_CLASS } from './gallery-tile';
import { queueGroupAction } from './group-write';
import type { PrinceListView } from './list-view';
import type { SelectionHost } from './selection-host';
import { ownElement, ownElements } from './own-rows';
import { HEADING_CLASS, ITEM_CLASS, LINE_ATTR, lineOf, TEXT_CLASS } from './render-list';
import { CHANGED_ELSEWHERE_NOTICE, writePlanned } from './write';

const DROP_ABOVE = 'princelists-drop-above';
const DROP_BELOW = 'princelists-drop-below';

// In the order they show. Every row and heading carries its line, and hidden rows aren't drawn.
export function shownRows(listEl: HTMLElement): ShownRow[] {
	return ownElements(listEl, `[${LINE_ATTR}]`).map((el) => ({
		line: lineOf(el) as number,
		kind: el.hasClass(HEADING_CLASS) ? 'heading' : el.hasClass(ITEM_CLASS) ? 'item' : el.hasClass(TEXT_CLASS) ? 'text' : 'untouched',
	}));
}

/**
 * A dragged item's drop, a dragged heading's, which moves its whole section, a dragged text's, or a
 * dragged selection's, with the rows the drag carries at their lines when it was aimed.
 */
export type RowDrop = { item: Drop } | { section: SectionDrop } | { text: TextDrop } | { group: GroupDrop; rows: readonly number[] };

function aimDrop(shown: readonly ShownRow[], dragged: ShownRow, over: { line: number; below: boolean }): RowDrop | null {
	if (dragged.kind === 'heading') {
		const section = sectionDropAt(shown, dragged.line, over);
		return section && { section };
	}
	if (dragged.kind === 'text') {
		const text = textDropAt(shown, dragged.line, over);
		return text && { text };
	}
	const item = dropAt(shown, dragged.line, over);
	return item && { item };
}

/**
 * The drop for a drag aimed `over` a row: a dragged selection's when the drag carries the selection,
 * with `others` its other rows, aimed with those still there, one selected row included; else, with
 * `others` null, the dragged row's own. A selection of one row aims only where the row's own drop
 * would, so it shows no drop line where the move changes nothing.
 */
export function aimCarried(
	shown: readonly ShownRow[],
	dragged: ShownRow,
	others: readonly TrackedLine[] | null,
	over: { line: number; below: boolean },
): RowDrop | null {
	const own = aimDrop(shown, dragged, over);
	if (!others) return own;
	const moving = [dragged.line, ...others.flatMap((row) => (row.line === null ? [] : [row.line]))];
	if (moving.length === 1 && !own) return null;
	return aimGroupDrop(shown, moving, over);
}

// A dragged selection's drop, aimed as groupDropAt aims it with the rows on `moving`.
function aimGroupDrop(shown: readonly ShownRow[], moving: readonly number[], over: { line: number; below: boolean }): RowDrop | null {
	const group = groupDropAt(shown, moving, over);
	return group && { group, rows: moving };
}

// Takes the drop line off `marked` and shows it for `drop`. Returns the element that shows it now.
export function markDrop(listEl: HTMLElement, marked: HTMLElement | null, drop: RowDrop | null): HTMLElement | null {
	if (!drop) return markDropLine(listEl, marked, null);
	const { line, above } = 'item' in drop ? drop.item : 'section' in drop ? drop.section : 'text' in drop ? drop.text : drop.group;
	return markDropLine(listEl, marked, { line, above });
}

/** Moves the drop indicator from `marked` to `target.line` (above or below it), or clears it when null. */
export function markDropLine(
	listEl: HTMLElement,
	marked: HTMLElement | null,
	target: { line: number; above: boolean } | null,
): HTMLElement | null {
	marked?.removeClass(DROP_ABOVE, DROP_BELOW);
	if (!target) return null;
	let next = ownElement(listEl, `[${LINE_ATTR}="${target.line}"]`);
	let above = target.above;
	// In gallery mode, "below a heading/text" directly before a grid's first tile reads as "before that first tile".
	if (next && !above && !next.hasClass(GALLERY_TILE_CLASS)) {
		const all = ownElements(listEl, `[${LINE_ATTR}]`);
		const after = all[all.indexOf(next) + 1];
		if (after?.hasClass(GALLERY_TILE_CLASS)) {
			next = after;
			above = true;
		}
	}
	next?.addClass(above ? DROP_ABOVE : DROP_BELOW);
	return next;
}

// `line` is the dragged row's: an item's title line, a heading's, or a text's first.
export function queueDrop(view: PrinceListView, line: number, drop: RowDrop): void {
	if ('item' in drop) queueMove(view, line, drop.item.place);
	else if ('section' in drop) queueSectionMove(view, line, drop.section.before);
	else if ('text' in drop) queueTextMove(view, line, drop.text.place);
	else queueSelectionDrop(view, drop.rows, drop.group.place);
}

// The message counts what moves by name: a selected heading's selected items come with it, so they
// aren't counted.
function queueSelectionDrop(view: PrinceListView, rows: readonly number[], place: GroupPlace): void {
	const { items, headings } = groupCount(view.text, contentStartLine(view.text), rows);
	queueGroupMove(view, rows, place, `${countPhrase(items, headings)} moved.`);
}

// The move waits on the view's write queue, and its item and place follow the edits that land before
// it runs.
export function queueMove(view: PrinceListView, line: number, place: ItemPlace): void {
	const file = view.file;
	if (!file) return;
	const heading = landingHeadingFor(view, place);
	const landing = heading === null ? null : view.editing.track(heading);
	const item = view.editing.track(line);
	const at = itemPlaceLine(place);
	const anchor = at === null ? null : view.editing.track(at);
	void view.enqueue(async () => {
		try {
			if (view.viewClosed || view.file !== file) return;
			if (item.line === null || anchor?.line === null) {
				new Notice(CHANGED_ELSEWHERE_NOTICE);
				return;
			}
			const moved = await writePlanned(view, (text) => {
				const to = followPlace(place, anchor?.line ?? null);
				return item.line === null || !to ? null : planItemMove(text, contentStartLine(text), item.line, to);
			});
			if (!moved) return;
			expandLanded(view, landing);
			// Obsidian's echo of the write returns early in setViewData, so the view draws the move.
			view.render();
		} finally {
			view.editing.untrack(item);
			if (anchor) view.editing.untrack(anchor);
			if (landing) view.editing.untrack(landing);
		}
	});
}

// As queueMove, for the text that starts on `start`. Only a heading's place can be in a collapsed
// section, which opens once the text lands there.
function queueTextMove(view: PrinceListView, start: number, place: TextPlace): void {
	const file = view.file;
	if (!file) return;
	const text = view.editing.track(start);
	const anchor = view.editing.track(placeAnchor(place));
	void view.enqueue(async () => {
		try {
			if (view.viewClosed || view.file !== file) return;
			if (text.line === null || anchor.line === null) {
				new Notice(CHANGED_ELSEWHERE_NOTICE);
				return;
			}
			const moved = await writePlanned(view, (current) =>
				text.line === null || anchor.line === null ? null : planTextMove(current, contentStartLine(current), text.line, placeOn(place, anchor.line)),
			);
			if (!moved) return;
			if ('underHeading' in place) expandLanded(view, anchor);
			view.render();
		} finally {
			view.editing.untrack(text);
			view.editing.untrack(anchor);
		}
	});
}

// As queueMove: the heading and the one the section goes before follow the edits that land first.
export function queueSectionMove(view: PrinceListView, headingLine: number, before: number | null): void {
	const file = view.file;
	if (!file) return;
	const heading = view.editing.track(headingLine);
	const anchor = before === null ? null : view.editing.track(before);
	void view.enqueue(async () => {
		try {
			if (view.viewClosed || view.file !== file) return;
			if (heading.line === null || anchor?.line === null) {
				new Notice(CHANGED_ELSEWHERE_NOTICE);
				return;
			}
			const moved = await writePlanned(view, (text) =>
				heading.line === null ? null : planSectionMove(text, contentStartLine(text), heading.line, anchor?.line ?? null),
			);
			if (moved) view.render();
		} finally {
			view.editing.untrack(heading);
			if (anchor) view.editing.untrack(anchor);
		}
	});
}

/**
 * Moves the rows on `rows` to `place` in one write, on the view's write queue, as queueMove does one
 * item: the rows and the place's line follow the edits that land first, and once the move is written
 * a collapsed section the loose items land in opens. After the move it offers `message` with an Undo
 * button.
 */
export function queueGroupMove(view: SelectionHost, rows: readonly number[], place: GroupPlace, message: string): void {
	const landing = landingHeading(view.text, contentStartLine(view.text), rows, place);
	const at = placeLine(place);
	queueGroupAction(
		view,
		at === null ? rows : [...rows, at],
		(text, contentStart, now) => {
			if (at === null) return planGroupMove(text, contentStart, now, place);
			return planGroupMove(text, contentStart, now.slice(0, -1), placeAt(place, now[now.length - 1] as number));
		},
		() => message,
		landing,
	);
}

// The line a place is on, or null for one on none.
function placeLine(place: GroupPlace): number | null {
	if (place === 'first') return null;
	if ('beforeSection' in place) return place.beforeSection;
	if ('endOf' in place) return place.endOf;
	return itemPlaceLine(place);
}

// The place on `line` instead of its own; a place on no line stays as it is.
function placeAt(place: GroupPlace, line: number): GroupPlace {
	if (place === 'first') return place;
	if ('beforeSection' in place) return place.beforeSection === null ? place : { beforeSection: line };
	if ('endOf' in place) return place.endOf === null ? place : { endOf: line };
	return itemPlaceAt(place, line);
}
