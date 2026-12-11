import { findOf } from './filter';
import type { PrinceListView } from './list-view';
import { NOTES_BLOCK_CLASS } from './notes-blocks';
import { showNotesFind } from './notes-find';
import { NOTES_TABLE_CLASS } from './notes-table';
import { isInNestedBlock, ownElements } from './own-rows';
import { ITEM_TITLE_CLASS, TEXT_CLASS } from './render-list';

/** What the list draws that Find colors: titles and texts. */
const FOUND_SELECTOR = `.${ITEM_TITLE_CLASS}, .${TEXT_CLASS}`;
const CARD_BLOCK_SELECTOR = `.${NOTES_BLOCK_CLASS}, .${NOTES_TABLE_CLASS}`;

/**
 * Colors what Cmd+F's words match in every title and text the list shows and in the open card's
 * notes, and takes it from titles, texts and blocks gone.
 */
export function paintFind(view: PrinceListView): void {
	const find = findOf(view.filter ?? '');
	const cardBlocks = view.card ? ownElements(view.card.el, CARD_BLOCK_SELECTOR) : [];
	view.findPaint.paintAll([...ownElements(view.listSizerEl, FOUND_SELECTOR), ...cardBlocks], find);
	if (view.card?.editor) showNotesFind(view.card.editor, find);
}

/** Colors what Cmd+F's words match in `el` once it's rendered, when it's one of the list's titles or texts or a block of the card's notes. */
export function paintRendered(view: PrinceListView, el: HTMLElement): void {
	if (view.viewClosed) return;
	const isOwnRow = el.matches(FOUND_SELECTOR) && view.listSizerEl.contains(el) && !isInNestedBlock(view.listSizerEl, el);
	const isCardBlock = el.hasClass(NOTES_BLOCK_CLASS) && !!view.card?.el.contains(el);
	if (isOwnRow || isCardBlock) {
		view.findPaint.paint(el, findOf(view.filter ?? ''));
		return;
	}
	const tableWrap = el.closest<HTMLElement>(`.${NOTES_TABLE_CLASS}`);
	if (tableWrap && view.card?.el.contains(tableWrap)) {
		view.findPaint.paint(tableWrap, findOf(view.filter ?? ''));
	}
}
