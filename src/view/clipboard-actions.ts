import { Menu, Notice } from 'obsidian';
import { countPhrase, planGroupDelete } from '../core/group-edits';
import { itemPlaceAt, itemPlaceLine } from '../core/list-actions';
import { extractCopyText, parsePastedItems, planPasteItems, type PastePlace } from '../core/paste';
import { planTextDelete } from '../core/text-actions';
import { contentStartLine, isListText } from '../obsidian/marker';
import { closeCard } from './card';
import { expandLanded } from './collapse';
import { queueGroupAction } from './group-write';
import { onMenuHide, trackWhileShown } from './menu-anchor';
import { showViewMenu } from './menu-press';
import { queueGroupMove } from './move';
import { addMoveChoices } from './move-menu';
import { clearSelection } from './select';
import type { SelectionHost } from './selection-host';
import { CHANGED_ELSEWHERE_NOTICE, SAVE_FAILED_NOTICE, writePlanned } from './write';

import { COPY_ICON, CUT_ICON, DUPLICATE_ICON, MOVE_HEADING_ICON, MOVE_LIST_ICON, PASTE_ICON } from '../constants';
export { COPY_ICON, CUT_ICON, DUPLICATE_ICON, MOVE_HEADING_ICON, MOVE_LIST_ICON, PASTE_ICON };

export async function writeClipboard(view: SelectionHost, text: string): Promise<boolean> {
	try {
		await view.contentEl.win.navigator.clipboard.writeText(text);
		return true;
	} catch (error) {
		console.error(error);
		new Notice("Couldn't copy to the clipboard.");
		return false;
	}
}

async function readClipboard(view: SelectionHost): Promise<string | null> {
	try {
		return await view.contentEl.win.navigator.clipboard.readText();
	} catch (error) {
		console.error(error);
		new Notice("Couldn't paste from the clipboard.");
		return null;
	}
}

export async function safeSave(view: SelectionHost): Promise<boolean> {
	try {
		await view.save();
		return true;
	} catch (error) {
		console.error(error);
		new Notice(SAVE_FAILED_NOTICE);
		return false;
	}
}

/** Copies the items on `rows` (with their notes) as raw Markdown to the clipboard. */
export async function copyItems(view: SelectionHost, rows: readonly number[]): Promise<boolean> {
	if (!view.file || !isListText(view.text) || rows.length === 0) return false;
	const extracted = extractCopyText(view.text, contentStartLine(view.text), { items: rows });
	if (!extracted) return false;
	if (!(await writeClipboard(view, extracted.text))) return false;
	new Notice(`${countPhrase(extracted.count, 0)} copied.`);
	return true;
}

/** Copies the text block starting at `start` as raw Markdown to the clipboard. */
export async function copyTextBlock(view: SelectionHost, start: number): Promise<boolean> {
	if (!view.file || !isListText(view.text)) return false;
	const extracted = extractCopyText(view.text, contentStartLine(view.text), { text: start });
	if (!extracted) return false;
	if (!(await writeClipboard(view, extracted.text))) return false;
	new Notice('Text copied.');
	return true;
}

/** Copies the items on `rows` first; only if the clipboard write succeeds, deletes them with Undo. */
export async function cutItems(
	view: SelectionHost,
	rows: readonly number[],
	options: { clearSelection?: boolean; onCut?: () => void; onFinish?: () => void } = {},
): Promise<void> {
	const file = view.file;
	if (!file || !isListText(view.text) || rows.length === 0) {
		options.onFinish?.();
		return;
	}
	const extracted = extractCopyText(view.text, contentStartLine(view.text), { items: rows });
	if (!extracted) {
		options.onFinish?.();
		return;
	}
	const tracked = [...new Set(rows)].map((line) => view.editing.track(line));
	let queued = false;
	try {
		if (!(await writeClipboard(view, extracted.text))) return;
		if (view.viewClosed || view.file !== file) return;
		const currentRows = tracked.map((t) => t.line);
		if (currentRows.some((line) => line === null)) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		const cutCardOpen = () => Boolean(view.card && view.selected !== null && tracked.some((t) => t.line === view.selected));
		if (cutCardOpen()) {
			if (!(await safeSave(view))) return;
			if (view.viewClosed || view.file !== file) return;
			if (cutCardOpen()) closeCard(view);
		}
		const freshRows = tracked.map((t) => t.line);
		if (freshRows.some((line) => line === null)) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		const message = `${countPhrase(extracted.count, 0)} cut.`;
		queued = true;
		queueGroupAction(
			view,
			freshRows as number[],
			planGroupDelete,
			() => message,
			null,
			() => {
				if (options.clearSelection) clearSelection(view);
			},
			options.onCut,
		);
		if (options.onFinish) {
			const onFinish = options.onFinish;
			void view.enqueue(() => {
				onFinish();
				return Promise.resolve();
			});
		}
	} finally {
		for (const item of tracked) view.editing.untrack(item);
		if (!queued) options.onFinish?.();
	}
}

/** Copies the text block at `start` first; only if the clipboard write succeeds, deletes it with Undo. */
export async function cutTextBlock(
	view: SelectionHost,
	start: number,
	options: { onCut?: () => void; onFinish?: () => void } = {},
): Promise<void> {
	const file = view.file;
	if (!file || !isListText(view.text)) {
		options.onFinish?.();
		return;
	}
	const extracted = extractCopyText(view.text, contentStartLine(view.text), { text: start });
	if (!extracted) {
		options.onFinish?.();
		return;
	}
	const tracked = view.editing.track(start);
	let queued = false;
	try {
		if (!(await writeClipboard(view, extracted.text))) return;
		if (view.viewClosed || view.file !== file) return;
		if (tracked.line === null) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		queued = true;
		queueGroupAction(
			view,
			[tracked.line],
			(text, contentStart, [at]) => (at === undefined ? null : planTextDelete(text, contentStart, at)),
			() => 'Text cut.',
			null,
			undefined,
			options.onCut,
		);
		if (options.onFinish) {
			const onFinish = options.onFinish;
			void view.enqueue(() => {
				onFinish();
				return Promise.resolve();
			});
		}
	} finally {
		view.editing.untrack(tracked);
		if (!queued) options.onFinish?.();
	}
}

/** Reads the clipboard and pastes parsed items at `place` in one guarded write with Undo. */
export async function pasteAt(
	view: SelectionHost,
	place: PastePlace,
	options: { clearSelection?: boolean; onPasted?: (firstLine: number) => void } = {},
): Promise<void> {
	const file = view.file;
	if (!file || !isListText(view.text)) return;
	const anchorLine = pastePlaceLine(place);
	const tracked = anchorLine === null ? null : view.editing.track(anchorLine);
	const collapseHeading = pasteCollapseHeading(place);
	const trackedHeading = collapseHeading === null ? null : view.editing.track(collapseHeading);
	try {
		const raw = await readClipboard(view);
		if (raw === null || view.viewClosed || view.file !== file) return;
		if (parsePastedItems(raw, '\n').length === 0) {
			new Notice('Nothing to paste.');
			return;
		}
		await view.enqueue(async () => {
			if (view.viewClosed || view.file !== file || !isListText(view.text)) return;
			if (tracked && tracked.line === null) {
				new Notice(CHANGED_ELSEWHERE_NOTICE);
				return;
			}
			let before = '';
			let inserted = 0;
			let headings = 0;
			let firstLine = 0;
			const written = await writePlanned(view, (text) => {
				before = text;
				const trackedLine = tracked ? tracked.line : null;
				if (tracked && trackedLine === null) return null;
				const resolved = trackedLine !== null ? pastePlaceAt(place, trackedLine) : place;
				const planned = planPasteItems(text, contentStartLine(text), resolved, raw);
				if (!planned) return null;
				inserted = planned.inserted;
				headings = planned.headings;
				firstLine = planned.firstLine;
				return planned;
			});
			if (!written || view.viewClosed || view.file !== file) return;
			expandLanded(view, trackedHeading);
			if (options.clearSelection) clearSelection(view);
			view.render();
			view.offerGroupUndo(`${countPhrase(inserted, headings)} pasted.`, before, written.next, written.edit);
			options.onPasted?.(firstLine);
		});
	} finally {
		if (tracked) view.editing.untrack(tracked);
		if (trackedHeading) view.editing.untrack(trackedHeading);
	}
}

/**
 * Saves an open card first if needed, then invokes `onDuplicate` with the tracked line so unsaved
 * edits in the open card are included in the duplicate.
 */
export async function duplicateOpenItem(
	view: SelectionHost,
	line: number,
	onDuplicate: (currentLine: number) => void,
): Promise<void> {
	const file = view.file;
	if (!file || !isListText(view.text)) return;
	const tracked = view.editing.track(line);
	try {
		if (view.card && view.selected === line) {
			if (!(await safeSave(view))) return;
			if (view.viewClosed || view.file !== file) return;
		}
		if (tracked.line === null) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		onDuplicate(tracked.line);
	} finally {
		view.editing.untrack(tracked);
	}
}

/**
 * Opens the heading-choice menu anchored at `anchorEl` to move a single item on `line` to a
 * heading (or top of list), optionally appending a Move to list… entry at the bottom.
 */
export function openSingleMoveHeadingMenu(
	view: SelectionHost,
	line: number,
	anchorEl: HTMLElement,
	options: {
		closeOpenCard?: boolean;
		includeMoveToList?: boolean;
		onMoveToList?: (currentLine: number) => void;
		onClose?: () => void;
	} = {},
): void {
	const file = view.file;
	if (view.viewClosed || !file) {
		options.onClose?.();
		return;
	}
	const menu = new Menu();
	const tracked = trackWhileShown(view, line, menu);
	let acted = false;
	const finishAfterQueue = () => {
		void view.enqueue(() => {
			options.onClose?.();
			return Promise.resolve();
		});
	};
	addMoveChoices(view, menu, (headingLine) => {
		acted = true;
		if (view.viewClosed || view.file !== file) {
			options.onClose?.();
			return;
		}
		const currentLine = tracked.line;
		if (currentLine === null) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			options.onClose?.();
			return;
		}
		if (options.closeOpenCard && view.card && view.selected === currentLine) {
			const moveItem = view.editing.track(currentLine);
			const moveHeading = headingLine === null ? null : view.editing.track(headingLine);
			void safeSave(view)
				.then((saved) => {
					if (!saved || view.viewClosed || view.file !== file) {
						options.onClose?.();
						return;
					}
					if (moveItem.line === null || (moveHeading && moveHeading.line === null)) {
						new Notice(CHANGED_ELSEWHERE_NOTICE);
						options.onClose?.();
						return;
					}
					if (view.card && view.selected === moveItem.line) closeCard(view);
					queueGroupMove(view, [moveItem.line], { endOf: moveHeading ? moveHeading.line : null }, '1 item moved.');
					finishAfterQueue();
				})
				.finally(() => {
					view.editing.untrack(moveItem);
					if (moveHeading) view.editing.untrack(moveHeading);
				});
			return;
		}
		queueGroupMove(view, [currentLine], { endOf: headingLine }, '1 item moved.');
		finishAfterQueue();
	});
	if (options.includeMoveToList && options.onMoveToList) {
		const onMoveToList = options.onMoveToList;
		menu.addSeparator();
		menu.addItem((entry) =>
			entry
				.setTitle('Move to list…')
				.setIcon(MOVE_LIST_ICON)
				.onClick(() => {
					acted = true;
					if (view.viewClosed || view.file !== file) {
						options.onClose?.();
						return;
					}
					const currentLine = tracked.line;
					if (currentLine === null) {
						new Notice(CHANGED_ELSEWHERE_NOTICE);
						options.onClose?.();
						return;
					}
					onMenuHide(menu, () => {
						if (view.viewClosed || view.file !== file) {
							options.onClose?.();
							return;
						}
						onMoveToList(currentLine);
					});
				}),
		);
	}
	onMenuHide(menu, () => {
		if (!acted) options.onClose?.();
	});
	const { left, bottom, width } = anchorEl.getBoundingClientRect();
	showViewMenu(view, menu, () => menu.showAtPosition({ x: left, y: bottom, width, overlap: true }, anchorEl.doc));
}

function pastePlaceLine(place: PastePlace): number | null {
	if (place === 'first') return null;
	if ('endOf' in place) return place.endOf;
	return itemPlaceLine(place);
}

function pastePlaceAt(place: PastePlace, line: number): PastePlace {
	if (place === 'first') return place;
	if ('endOf' in place) return place.endOf === null ? place : { endOf: line };
	return itemPlaceAt(place, line);
}

function pasteCollapseHeading(place: PastePlace): number | null {
	if (place === 'first') return null;
	if ('firstUnder' in place) return place.firstUnder;
	if ('endOf' in place) return place.endOf;
	return null;
}
