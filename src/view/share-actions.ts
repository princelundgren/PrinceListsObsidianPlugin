import { Notice } from 'obsidian';
import { SHARE_ICON } from '../constants';
import { headingText, type RowFilter } from '../core/display';
import { formatSharedItem, formatSharedList, formatSharedSchedule, formatSharedSection, formatSharedSelection, type SharedScheduleInput } from '../core/share';
import { NO_LIT_TAGS } from '../core/tags';
import { isListText } from '../obsidian/marker';
import type { ListBlock } from './list-block';
import type { PrinceListView } from './list-view';
import { rowFilter } from './render-list';
import type { SelectionHost } from './selection-host';

export { SHARE_ICON };

export interface SharePayload {
	title: string;
	text: string;
	fallbackNotice: string;
}

/**
 * Hands `text` to the platform's Web Share API (`navigator.share`) when available, falling back to
 * `navigator.clipboard.writeText` with `fallbackNotice` on desktop, Android WebView, or non-abort
 * share errors.
 */
export async function shareText(win: Window, payload: SharePayload): Promise<boolean> {
	const nav = win.navigator;
	if (typeof nav?.share === 'function') {
		try {
			await nav.share({ title: payload.title, text: payload.text });
			return true;
		} catch (error) {
			if (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError') return false;
		}
	}
	try {
		await nav.clipboard.writeText(payload.text);
		new Notice(payload.fallbackNotice);
		return true;
	} catch (error) {
		console.error(error);
		new Notice("Couldn't copy to the clipboard.");
		return false;
	}
}

/** Shares the list view's currently visible items and sections as clean plain text. */
export function shareList(view: PrinceListView): Promise<boolean> {
	if (!view.file || !isListText(view.text)) return Promise.resolve(false);
	const { lines, model, inherited } = view.parse();
	const title = view.file.basename;
	const text = formatSharedList(lines, model, new Date(), rowFilter(view, null), inherited, title);
	if (text === null) {
		new Notice('Nothing to share.');
		return Promise.resolve(false);
	}
	return shareText(view.contentEl.win, { title, text, fallbackNotice: 'List copied to clipboard.' });
}

/** Shares an embedded list block's visible items and sections as clean plain text. */
export function shareBlockList(block: ListBlock): Promise<boolean> {
	if (!block.file || !isListText(block.text)) return Promise.resolve(false);
	const { lines, model, inherited } = block.parse();
	const title = block.file.basename;
	const text = formatSharedList(lines, model, new Date(), blockFilter(block), inherited, title);
	if (text === null) {
		new Notice('Nothing to share.');
		return Promise.resolve(false);
	}
	return shareText(block.contentEl.win, { title, text, fallbackNotice: 'List copied to clipboard.' });
}

/** Shares one section of a list view as clean plain text. */
export function shareSection(view: PrinceListView, headingLine: number): Promise<boolean> {
	if (!view.file || !isListText(view.text)) return Promise.resolve(false);
	const { lines, model, inherited } = view.parse();
	const text = formatSharedSection(lines, model, new Date(), rowFilter(view, null), inherited, headingLine);
	if (text === null) {
		new Notice('Nothing to share.');
		return Promise.resolve(false);
	}
	const title = headingText(lines, headingLine).trim() || view.file.basename;
	return shareText(view.contentEl.win, { title, text, fallbackNotice: 'Section copied to clipboard.' });
}

/** Shares one section of an embedded list block as clean plain text. */
export function shareBlockSection(block: ListBlock, headingLine: number): Promise<boolean> {
	if (!block.file || !isListText(block.text)) return Promise.resolve(false);
	const { lines, model, inherited } = block.parse();
	const text = formatSharedSection(lines, model, new Date(), blockFilter(block), inherited, headingLine);
	if (text === null) {
		new Notice('Nothing to share.');
		return Promise.resolve(false);
	}
	const title = headingText(lines, headingLine).trim() || block.file.basename;
	return shareText(block.contentEl.win, { title, text, fallbackNotice: 'Section copied to clipboard.' });
}

/** Shares the currently selected items and headings as clean plain text. */
export function shareSelection(view: SelectionHost): Promise<boolean> {
	const rows = view.selection.lines();
	if (!view.file || !isListText(view.text) || rows.length === 0) return Promise.resolve(false);
	const { lines, model } = view.parse();
	const text = formatSharedSelection(lines, model, rows);
	if (text === null) {
		new Notice('Nothing to share.');
		return Promise.resolve(false);
	}
	return shareText(view.contentEl.win, { title: view.file.basename, text, fallbackNotice: 'Selection copied to clipboard.' });
}

/** Shares a single item (with its notes) as clean plain text. */
export function shareItem(view: SelectionHost, titleLine: number): Promise<boolean> {
	if (!view.file || !isListText(view.text)) return Promise.resolve(false);
	const { lines, model } = view.parse();
	const text = formatSharedItem(lines, model, titleLine);
	if (text === null) {
		new Notice('Nothing to share.');
		return Promise.resolve(false);
	}
	return shareText(view.contentEl.win, { title: view.file.basename, text, fallbackNotice: 'Item copied to clipboard.' });
}

/** Shares what the Schedule currently shows as clean plain text. */
export function shareSchedule(win: Window, input: SharedScheduleInput): Promise<boolean> {
	const text = formatSharedSchedule(input);
	if (text === null) {
		new Notice('Nothing to share.');
		return Promise.resolve(false);
	}
	const title = input.mode === 'day' && input.dayLabel.trim() ? `Schedule — ${input.dayLabel.trim()}` : 'Schedule';
	return shareText(win, { title, text, fallbackNotice: 'Schedule copied to clipboard.' });
}

function blockFilter(block: ListBlock): RowFilter {
	return {
		showArchived: block.showArchived,
		starredOnly: false,
		archiveDelayMs: block.archiveDelay.ms,
		find: null,
		lit: NO_LIT_TAGS,
		keepLine: null,
		collapsed: new Set(),
	};
}
