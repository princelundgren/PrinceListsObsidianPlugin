import { Notice, Platform } from 'obsidian';
import { sectionHeadingOf } from '../core/collapsed';
import { moveFromDrawn, type ShownRow } from '../core/drop';
import type { TrackedLine } from '../core/editing';
import { groupCount, type GroupPlace } from '../core/group-actions';
import { countPhrase } from '../core/group-edits';
import { itemPlaceAt, itemPlaceLine, planItemMove, planSectionMove, type ItemPlace } from '../core/list-actions';
import { placeAnchor, placeOn, planTextMove, type TextPlace } from '../core/text-actions';
import { contentStartLine } from '../obsidian/marker';
import { closeBlockCard } from './block-card';
import { closeBlockField } from './block-fields';
import { commitBlockHeadingField } from './block-heading';
import { CARD_CLASS, isNewEmptyItem } from './card';
import { targetOf } from './dom';
import type { RowDragHost } from './drag-host';
import { enableMouseDrag } from './drag-mouse';
import { enableTouchDrag } from './drag-touch';
import { GALLERY_IMG_CLASS } from './gallery-tile';
import type { ListBlock } from './list-block';
import { queueGroupMove, shownRows } from './move';
import { NOTES_CODEMIRROR_CLASS } from './notes-editor';
import { eventInNestedBlock, pathUnder } from './own-rows';
import { HEADING_CLASS, ITEM_CLASS, TEXT_CLASS, TICK_SELECTOR } from './render-list';
import { clearSelection, selectOnHold } from './select';
import { closeTextEditor } from './text-editor';
import { CHANGED_ELSEWHERE_NOTICE, tryEdit } from './write';

// Top-level blocks drag items, headings and text blocks; compact nested blocks drag only items.
// Nothing scrolls at the edges: the note's scroller is Obsidian's (spec, "A list inside another note").
export function blockDragHost(block: ListBlock): RowDragHost {
	// The latest drag's rows, kept past its untrack, which comes before its drop.
	let drag: DrawnRows | null = null;
	let trackCount = 0;
	let cardItem: TrackedLine | null = null;
	const forgetCardItem = (): void => {
		if (cardItem) block.editing.untrack(cardItem);
		cardItem = null;
	};
	block.register(forgetCardItem);
	return {
		component: block,
		rowsEl: block.rowsEl,
		edgeScroll: null,
		liftScrollEl: null,
		dragsHeadings: !block.compact,
		get hasOpenCard() {
			return block.card !== null;
		},
		get swallowNextClick() {
			return block.swallowNextClick;
		},
		set swallowNextClick(value: boolean) {
			block.swallowNextClick = value;
		},
		beforeLift: (forHold = false) => {
			if (block.compact) closeBlockField(block, true);
			else {
				forgetCardItem();
				const line = forHold && Platform.isMobile && block.card && !isNewEmptyItem(block, block.selected) ? block.selected : null;
				cardItem = line === null ? null : block.editing.track(line);
				commitBlockHeadingField(block);
				closeTextEditor(block, null);
				closeBlockCard(block, { animate: false });
			}
		},
		// drawIfChanged waits while a drag holds the rows, so the field closed at the lift can't end it;
		// any other draw ends it with no drop. It aims with drawn lines; the move maps them to current ones.
		track: (line) => {
			if (trackCount === 0) {
				block.dragging = true;
				drag = block.rowsMatchText() ? trackDrawn(block) : null;
			}
			trackCount++;
			const row = drag?.now[drag.drawn.findIndex((shown) => shown.line === line)];
			return {
				get line() {
					return block.dragging && row?.line != null ? line : null;
				},
			};
		},
		untrack: () => {
			trackCount = Math.max(0, trackCount - 1);
			if (trackCount > 0) return;
			forgetCardItem();
			for (const row of drag?.now ?? []) block.editing.untrack(row);
			block.dragging = false;
			block.drawIfChanged();
		},
		dragged: (line) => (block.compact ? null : block.selection.linesWith(line)),
		endSelection: () => {
			if (!block.compact) clearSelection(block);
		},
		drop: (line, drop) => {
			forgetCardItem();
			if ('group' in drop && drag) queueBlockGroupMove(block, drag, drop.rows, drop.group.place);
			else if ('item' in drop && drag) queueBlockMove(block, drag, line, drop.item.place);
			else if ('section' in drop && drag) queueBlockSectionMove(block, drag, line, drop.section.before);
			else if ('text' in drop && drag) queueBlockTextMove(block, drag, line, drop.text.place);
		},
		selectsOnHold: !block.compact,
		selectHold: (line) => {
			if (block.compact) return;
			const card = cardItem?.line ?? null;
			forgetCardItem();
			selectOnHold(block, line, card);
		},
	};
}

/** The rows a drag aims with, as drawn, and each one's line as it is now. */
interface DrawnRows {
	drawn: ShownRow[];
	now: TrackedLine[];
}

function trackDrawn(block: ListBlock): DrawnRows {
	const drawn = shownRows(block.rowsEl);
	return { drawn, now: drawn.map((row) => block.editing.track(row.line)) };
}

/**
 * Whether a mouse press under `rootEl` can lift the row it is on: a plain main-button press, as a
 * modified one selects, on a row, heading or text (not an open card, checkbox, field, or a link or
 * picture in an item or heading title).
 */
export function pressCanLift(rootEl: HTMLElement, evt: MouseEvent, dragsHeadings = true): boolean {
	if (evt.button !== 0 || evt.shiftKey || evt.ctrlKey || evt.metaKey || evt.altKey) return false;
	const path = pathUnder(rootEl, evt);
	const row = path.find((el) => el.hasClass(ITEM_CLASS) || (dragsHeadings && el.hasClass(HEADING_CLASS)) || el.hasClass(TEXT_CLASS));
	if (!row || row.hasClass(CARD_CLASS)) return false;
	const target = targetOf(evt);
	if (!target || target.closest(`${TICK_SELECTOR}, textarea, input, button`)) return false;
	const media = target.closest<HTMLElement>('a, img');
	if (!row.hasClass(TEXT_CLASS) && media && !media.hasClass(GALLERY_IMG_CLASS)) return false;
	return true;
}

export function enableBlockDrag(block: ListBlock): void {
	const host = block.dragHost();
	const { rowsEl } = block;
	enableMouseDrag(host);
	// In the capture phase, as in the list view: the tap or mouse release that ends a drag or hold
	// isn't a click.
	block.registerDomEvent(
		rowsEl,
		'click',
		(evt) => {
			if (!block.swallowNextClick) return;
			block.swallowNextClick = false;
			evt.preventDefault();
			evt.stopPropagation();
		},
		{ capture: true },
	);
	// A hold that sent no click must not eat a later tap, nor a right-click with a mouse, which sends no touch.
	block.registerDomEvent(rowsEl, 'pointerdown', () => (block.swallowNextClick = false), { capture: true });
	if (!Platform.isMobile) return;
	enableTouchDrag(host);
	// In the capture phase, as in the list view: a hold on a row opens no menu.
	block.registerDomEvent(
		rowsEl,
		'contextmenu',
		(evt) => {
			const target = targetOf(evt);
			if (!target || eventInNestedBlock(block.contentEl, evt)) return;
			const editor = target.closest(`textarea, .${NOTES_CODEMIRROR_CLASS}`);
			if (editor && block.contentEl.contains(editor)) return;
			const row = target.closest<HTMLElement>(`.${ITEM_CLASS}, .${HEADING_CLASS}, .${TEXT_CLASS}`);
			if (!row || !block.contentEl.contains(row) || row.hasClass(CARD_CLASS)) return;
			if (block.compact && !row.hasClass(ITEM_CLASS)) return;
			evt.preventDefault();
			evt.stopPropagation();
			block.swallowNextClick = true;
		},
		{ capture: true },
	);
}

// As the list view's queueMove, with `line` and `place` on the drawn lines: the drawn rows follow the
// block's own edits that land before the move runs, which then maps them to the lines as they are. A
// change from elsewhere meanwhile writes nothing, as for a tick.
function queueBlockMove(block: ListBlock, drag: DrawnRows, line: number, place: ItemPlace): void {
	const file = block.file;
	const seen = block.outsideChanges;
	const now = drag.now.map((row) => (row.line === null ? row : block.editing.track(row.line)));
	void block.enqueue(async () => {
		try {
			if (block.viewClosed || block.file !== file) return;
			const move = block.outsideChanges === seen && moveFromDrawn(drag.drawn, now.map((row) => row.line), line, place);
			if (!move) {
				new Notice(CHANGED_ELSEWHERE_NOTICE);
				return;
			}
			const text = block.editing.text;
			const anchorLine = itemPlaceLine(move.to);
			const landing = anchorLine === null ? null : sectionHeadingOf(block.parse().model, anchorLine);
			const trackedLanding = landing === null ? null : block.editing.track(landing);
			try {
				const moved = tryEdit(() => planItemMove(text, contentStartLine(text), move.from, move.to));
				if (moved && (await block.write(moved.next, text, moved.edit)) === 'written' && !block.field) {
					if (trackedLanding?.line != null) block.collapsed.expand(trackedLanding.line);
					block.drawIfChanged();
				}
			} finally {
				if (trackedLanding) block.editing.untrack(trackedLanding);
			}
		} finally {
			for (const row of now) block.editing.untrack(row);
		}
	});
}

function queueBlockSectionMove(block: ListBlock, drag: DrawnRows, headingLine: number, before: number | null): void {
	const file = block.file;
	const seen = block.outsideChanges;
	const now = drag.now.map((row) => (row.line === null ? row : block.editing.track(row.line)));
	const drawnIndex = (line: number) => drag.drawn.findIndex((shown) => shown.line === line);
	const fromIdx = drawnIndex(headingLine);
	const beforeIdx = before === null ? -1 : drawnIndex(before);
	void block.enqueue(async () => {
		try {
			if (block.viewClosed || block.file !== file) return;
			const from = fromIdx >= 0 ? (now[fromIdx]?.line ?? null) : null;
			const targetBefore = before === null ? null : beforeIdx >= 0 ? (now[beforeIdx]?.line ?? null) : null;
			if (block.outsideChanges !== seen || from === null || (before !== null && targetBefore === null)) {
				new Notice(CHANGED_ELSEWHERE_NOTICE);
				return;
			}
			const text = block.editing.text;
			const moved = tryEdit(() => planSectionMove(text, contentStartLine(text), from, targetBefore));
			if (moved && (await block.write(moved.next, text, moved.edit)) === 'written' && !block.field) block.drawIfChanged();
		} finally {
			for (const row of now) block.editing.untrack(row);
		}
	});
}

function drawnToNow(drag: DrawnRows, line: number): number | null {
	const idx = drag.drawn.findIndex((shown) => shown.line === line);
	return idx >= 0 ? (drag.now[idx]?.line ?? null) : null;
}

function mapGroupPlace(drag: DrawnRows, place: GroupPlace): GroupPlace | null {
	if (place === 'first') return place;
	if ('beforeSection' in place) {
		if (place.beforeSection === null) return place;
		const mapped = drawnToNow(drag, place.beforeSection);
		return mapped === null ? null : { beforeSection: mapped };
	}
	if ('endOf' in place) {
		if (place.endOf === null) return place;
		const mapped = drawnToNow(drag, place.endOf);
		return mapped === null ? null : { endOf: mapped };
	}
	const anchor = itemPlaceLine(place);
	if (anchor === null) return place;
	const mapped = drawnToNow(drag, anchor);
	return mapped === null ? null : itemPlaceAt(place, mapped);
}

function queueBlockGroupMove(block: ListBlock, drag: DrawnRows, rows: readonly number[], place: GroupPlace): void {
	const mappedRows: number[] = [];
	for (const row of rows) {
		const now = drawnToNow(drag, row);
		if (now === null) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		mappedRows.push(now);
	}
	const mappedPlace = mapGroupPlace(drag, place);
	if (!mappedPlace) {
		new Notice(CHANGED_ELSEWHERE_NOTICE);
		return;
	}
	const { items, headings } = groupCount(block.text, contentStartLine(block.text), mappedRows);
	queueGroupMove(block, mappedRows, mappedPlace, `${countPhrase(items, headings)} moved.`);
}

function queueBlockTextMove(block: ListBlock, drag: DrawnRows, start: number, place: TextPlace): void {
	const file = block.file;
	const seen = block.outsideChanges;
	const now = drag.now.map((row) => (row.line === null ? row : block.editing.track(row.line)));
	const drawnIndex = (line: number) => drag.drawn.findIndex((shown) => shown.line === line);
	const fromIdx = drawnIndex(start);
	const anchorIdx = drawnIndex(placeAnchor(place));
	void block.enqueue(async () => {
		try {
			if (block.viewClosed || block.file !== file) return;
			const from = fromIdx >= 0 ? (now[fromIdx]?.line ?? null) : null;
			const anchor = anchorIdx >= 0 ? (now[anchorIdx]?.line ?? null) : null;
			if (block.outsideChanges !== seen || from === null || anchor === null) {
				new Notice(CHANGED_ELSEWHERE_NOTICE);
				return;
			}
			const text = block.editing.text;
			const moved = tryEdit(() => planTextMove(text, contentStartLine(text), from, placeOn(place, anchor)));
			if (moved && (await block.write(moved.next, text, moved.edit)) === 'written' && !block.field) {
				if ('underHeading' in place && now[anchorIdx]?.line != null) block.collapsed.expand(now[anchorIdx].line);
				block.drawIfChanged();
			}
		} finally {
			for (const row of now) block.editing.untrack(row);
		}
	});
}
