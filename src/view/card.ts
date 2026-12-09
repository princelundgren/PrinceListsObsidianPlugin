import type { EditorView } from '@codemirror/view';
import { Notice, setIcon, type TFile } from 'obsidian';
import { itemRow, type ItemRow } from '../core/display';
import { UnsafeEditError } from '../core/edit-check';
import { isEmptyItem, planRemoval, type InsertedItem, type Removal } from '../core/empty-item';
import type { TrackedLine } from '../core/editing';
import { parseItemLine } from '../core/item-line';
import { missingTyping } from '../core/missing-typing';
import { itemAt } from '../core/parse';
import { contentStartLine } from '../obsidian/marker';
import { isCalendarEnabled } from '../obsidian/calendar-store';
import type { CardHost } from './card-host';
import {
	animateCardOpen,
	animateGalleryOverlayClose,
	animateRowClose,
	captureCardClose,
	clearClosingGalleryOverlays,
	freezeGalleryNotesHeight,
	GALLERY_MODAL_OPEN_CLASS,
	removeGalleryOverlay,
	type CardCloseSnapshot,
} from './card-animate';
import { buildCardReminderNote, reminderStatusNote, showCardReminderNote } from './card-reminder-note';
import { buildRepeatButton, closeRepeatPopover, isInRepeatPopover, showRepeatButton } from './card-repeat';
import { closeTagSheet, drawTagSheet } from './card-tag-sheet';
import { buildCardTags, buildTagButton, closeTagField, showCardTags } from './card-tags';
import { CARD_BUTTONS_CLASS, stopCardTagLine, watchCardTagLine } from './card-tag-line';
import { CARD_TOOLS_CLASS, toolsOf } from './card-tools';
import { buildWhenButton, showWhen } from './card-when';
import { closeDateSelector, isInDateSelector, refreshDateSelector } from './date-selector';
import { addHiddenLabel, fitHeight, HIDDEN_LABEL_CLASS } from './dom';
import { FIELD_CLASS, keepOneLine } from './fields';
import { findOf } from './filter';
import { handleTyped } from './list-follow';
import { lockNotesEditor, showNotesEditor } from './notes-editor';
import { showNotesFind } from './notes-find';
import { cardNotesSource } from './notes-source';
import { ownElement } from './own-rows';
import { addTickZone, buildRow, CHECKBOX_CLASS, ITEM_CLASS, ITEM_TITLE_CLASS, LINE_ATTR, setLine, showDone } from './render-list';
import { CHANGED_ELSEWHERE_NOTICE, showLostTypingNotice, UNSAFE_EDIT_NOTICE, writeAction } from './write';

import { CARD_CLASS } from './row-classes';
export { CARD_CLASS };
export const CARD_TITLE_CLASS = 'princelists-card-title';
export const CARD_NOTES_CLASS = 'princelists-card-notes';
export const CARD_ACTIONS_CLASS = 'princelists-card-actions';
export const CARD_STAR_CLASS = 'princelists-card-star';
export const GALLERY_OVERLAY_CLASS = 'princelists-gallery-overlay';
export const GALLERY_OVERLAY_CLOSE_CLASS = 'princelists-gallery-overlay-close';
export { GALLERY_MODAL_OPEN_CLASS };
export const NO_CARD_ANIMATIONS_CLASS = 'princelists-no-card-animations';
const GALLERY_DIALOG_CLASS = 'princelists-gallery-dialog';
const GALLERY_DIALOG_LIST_CLASS = 'princelists-gallery-dialog-list';

export interface Card {
	el: HTMLElement;
	/** The notes' editor. */
	editor: EditorView | null;
	/** Set when this card's own insert created its item, so closing it may remove the item again. */
	inserted: InsertedItem | null;
	/**
	 * Where the card was when an outside change took its item while it had focus.
	 * It closes on blur.
	 */
	lostAt: number | null;
	/** Centered modal backdrop when opened from gallery view, or null/undefined for inline cards. */
	overlay?: HTMLElement | null;
}

function shouldAnimateCards(view: CardHost): boolean {
	return view.overdueLook?.style.animateCards !== false;
}

// Opens the item at `titleLine` in place of its row, closing any open card first. The cursor goes at
// the end of the title only when `focusTitle` is set, so a tap on a row doesn't open the on-screen
// keyboard; the card itself takes focus otherwise, so Escape reaches it. A card opened on an item its
// own insert created passes `inserted`.
export function openCard(view: CardHost, titleLine: number, focusTitle = false, inserted?: InsertedItem): void {
	closeCard(view);
	view.editing.open(titleLine);
	const card: Card = { el: createCardElement(), editor: null, inserted: inserted ?? null, lostAt: null, overlay: null };
	view.card = card;
	const animate = shouldAnimateCards(view);
	let fromHeight = 0;
	if (view.isGallery?.()) {
		clearClosingGalleryOverlays(view.contentEl);
		const overlay = view.contentEl.createDiv({
			cls: animate ? GALLERY_OVERLAY_CLASS : [GALLERY_OVERLAY_CLASS, NO_CARD_ANIMATIONS_CLASS],
			attr: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Edit item' },
		});
		const dialog = overlay.createDiv({ cls: GALLERY_DIALOG_CLASS, attr: { tabindex: '-1' } });
		const closeBtn = dialog.createEl('button', {
			cls: GALLERY_OVERLAY_CLOSE_CLASS,
			attr: { type: 'button', 'aria-label': 'Close' },
		});
		setIcon(closeBtn, 'x');
		const list = dialog.createEl('ul', { cls: `princelists-items ${GALLERY_DIALOG_LIST_CLASS}` });
		list.append(card.el);
		card.overlay = overlay;
		setGalleryModalInert(view.contentEl, overlay, true);
		if (inserted) view.render();
		else refreshCard(view, card);
		if (card.editor) showNotesFind(card.editor, findOf(view.filter ?? ''));
	} else {
		// A new item has no row yet, nor does one that is hidden, so the view draws the card in its place.
		const row = ownElement(view.contentEl, `.${ITEM_CLASS}:not(.${CARD_CLASS})[${LINE_ATTR}="${titleLine}"]`);
		if (row) {
			fromHeight = row.getBoundingClientRect().height;
			refreshCard(view, card);
			view.dropBlock(row);
			const rowTitle = ownElement(row, `.${ITEM_TITLE_CLASS}`);
			if (rowTitle) view.findPaint?.forget(rowTitle);
			row.replaceWith(card.el);
			if (card.editor) showNotesFind(card.editor, findOf(view.filter ?? ''));
		} else {
			view.render();
		}
	}
	const tools = toolsOf(view);
	if (tools) watchCardTagLine(view, tools);
	const title = card.el.querySelector<HTMLTextAreaElement>(`.${CARD_TITLE_CLASS}`);
	if (title) fitHeight(title);
	if (!card.overlay && animate) animateCardOpen(card.el, fromHeight);
	if (focusTitle) {
		// A new item's card scrolls into view; any other is scrolled by whoever opened it, if at all.
		title?.focus({ preventScroll: !inserted });
		title?.setSelectionRange(title.value.length, title.value.length);
	} else card.el.focus({ preventScroll: true });
	view.onCardChange?.();
}

// The user closed the card in the view, in one of the ways the spec lists ("Selecting and adding"). An
// empty item the card created goes again, through the view's write queue, so an action queued after
// this one sees the list without it.
export function closeCard(view: CardHost, options?: { animate?: boolean }): void {
	const card = view.card;
	if (!card) return;
	const animate = (options?.animate ?? true) && shouldAnimateCards(view);
	const line = view.editing.selected;
	const file = view.file;
	const removingEmpty = Boolean(card.inserted && line !== null && file && isEmptyAt(view, line));
	const closeSnapshot = animate && !removingEmpty && !card.overlay && !view.isGallery?.() ? captureCardClose(card.el) : null;
	if (animate && card.overlay) freezeGalleryNotesHeight(card.el);
	endCard(view, card);
	if (removingEmpty && line !== null && file && card.inserted) {
		if (animate && card.overlay) {
			animateGalleryOverlayClose(card.overlay);
		} else {
			removeGalleryOverlay(card.overlay);
			card.el.remove();
		}
		const pending = view.editing.track(line);
		const inserted = card.inserted;
		void view.enqueue(() => removeEmptyItem(view, file, pending, inserted));
	} else {
		putRowBack(view, card, line, closeSnapshot, animate);
	}
	// After the card's element goes, so a field of its that had focus no longer counts.
	view.onCardChange?.();
	view.onCardClose?.();
}

// Puts the card's item back as a row, or leaves it out where it no longer shows.
function putRowBack(view: CardHost, card: Card, line: number | null, closeSnapshot: CardCloseSnapshot | null, animate: boolean): void {
	if (card.overlay || view.isGallery?.()) {
		if (animate && card.overlay) {
			animateGalleryOverlayClose(card.overlay);
		} else {
			removeGalleryOverlay(card.overlay);
			card.el.remove();
		}
		view.render();
		return;
	}
	const row = rowAt(view, line);
	if (row && view.isRowVisible(row)) {
		const rowEl = buildRow(view, view.sourcePath, row, view.blocks);
		card.el.replaceWith(rowEl);
		const title = ownElement(rowEl, `.${ITEM_TITLE_CLASS}`);
		if (title) view.findPaint?.paint(title, findOf(view.filter ?? ''));
		animateRowClose(rowEl, closeSnapshot);
		view.onRowPutBack?.();
	} else {
		card.el.remove();
		// The item may have shown only while its card was open, in a collapsed section or past the
		// filter, and its heading with it.
		if (row) view.render();
		else view.onRowPutBack?.();
	}
}

// Whether the open card is on `line` and holds an empty item its own insert added, which closing the
// card removes.
export function isNewEmptyItem(view: CardHost, line: number | null = view.selected): boolean {
	return view.card?.inserted != null && line !== null && line === view.selected && isEmptyAt(view, line);
}

export function focusCardTitle(view: CardHost): void {
	view.card?.el.querySelector<HTMLTextAreaElement>(`.${CARD_TITLE_CLASS}`)?.focus();
}

// Closes it without removing anything: its item is gone, or the view is about to draw from scratch.
export function dismissCard(view: CardHost): void {
	clearClosingGalleryOverlays(view.contentEl);
	const card = view.card;
	if (!card) return;
	endCard(view, card);
	removeGalleryOverlay(card.overlay);
	card.el.remove();
	view.onCardChange?.();
}

// Fills the card from the text, or, after a redraw, updates its line, its box and the
// fields without focus, which update after blur (spec, "Saving and outside changes").
export function refreshCard(view: CardHost, card: Card): void {
	// A lost card has no item to read: it keeps what it shows until it closes.
	if (card.lostAt !== null) return;
	const row = rowAt(view, view.editing.selected);
	if (row) {
		setLine(card.el, row.titleLine);
		card.el.querySelector(`.${HIDDEN_LABEL_CLASS}`)?.setText(row.label);
		showDone(card.el, row);
		showWhen(card, row.when, row.reminder, view.overdueLook.style.defaultReminderTime);
		refreshDateSelector(view);
		showStar(card.el, row.starred);
		showRepeatButton(card.el, row.repeats);
		showCardTags(card.el, row.tailTags);
		showCardReminderNote(
			card.el,
			reminderStatusNote({
				done: row.done,
				when: row.when,
				reminder: row.reminder,
				defaultHour: view.overdueLook.style.defaultReminderTime,
				calendarEnabled: isCalendarEnabled(view.app),
				outsideVault: view.file?.parent === null,
			}),
		);
	}
	drawTagSheet(view);
	const title = card.el.querySelector<HTMLTextAreaElement>(`.${CARD_TITLE_CLASS}`);
	const focused = card.el.doc.activeElement;
	if (title && focused !== title) title.value = view.editing.selectedTitle();
	const notes = card.el.querySelector<HTMLElement>(`.${CARD_NOTES_CLASS}`);
	// The format bar goes right after the notes, as their sibling, which the stylesheet hides it by.
	if (notes) card.editor = showNotesEditor(view, cardNotesSource(view, card), notes, notes);
}

export function cardTitleInput(view: CardHost, field: HTMLTextAreaElement): void {
	keepOneLine(field);
	handleTyped(view, view.editing.typeTitle(field.value));
}

// Everything after the title stays hidden while it is edited (spec, "Editing"), so leaving the field
// shows the title as the line now reads, and a tag typed at its end with the card's other tags.
export function cardTitleBlur(view: CardHost, field: HTMLTextAreaElement): void {
	view.editing.blurTitle();
	const card = view.card;
	if (!card || card.lostAt !== null) return;
	field.value = view.editing.selectedTitle();
	fitHeight(field);
	const row = rowAt(view, view.editing.selected);
	if (row) showCardTags(card.el, row.tailTags);
}

// An outside change took the card's item. A card with focus stays until it loses it, so the field
// isn't torn down mid-word, but its typing has nowhere to go any more: the notice says so, and its
// fields take no more typing. Typing that the change dropped from the file can be copied.
export function cardLost(view: CardHost, card: Card, line: number): void {
	const focused = card.el.doc.activeElement;
	// The repeat popover and the date selector have nothing left to write to. Closing one with focus
	// inside takes the focus with it, so no focusout would end the card: it closes with the popover.
	// Mobile's modals and tag sheet hold the user's attention as much, with or without focus in a
	// field; ending the card closes the sheet.
	const inPopover = isInRepeatPopover(view, focused) || isInDateSelector(view, focused);
	if (inPopover || view.repeatPopover?.modal || view.datePopover?.modal || view.tagSheet) {
		closeRepeatPopover(view);
		closeDateSelector(view);
		new Notice(CHANGED_ELSEWHERE_NOTICE);
		dismissCard(view);
		return;
	}
	closeRepeatPopover(view);
	closeDateSelector(view);
	if (card.el.contains(focused)) {
		card.lostAt = line;
		setLine(card.el, null);
		for (const field of card.el.querySelectorAll('textarea')) field.readOnly = true;
		if (card.editor) lockNotesEditor(card.editor);
		sayFieldLost(view, focusedText(card, focused), focused?.hasClass(CARD_TITLE_CLASS) ? 'title' : 'notes');
	} else {
		dismissCard(view);
	}
}

function focusedText(card: Card, focused: Element | null): string {
	if (card.editor?.dom.contains(focused)) return card.editor.state.doc.toString();
	return focused?.instanceOf(HTMLTextAreaElement) ? focused.value : '';
}

// For a field whose lines an outside change took: its typing can be copied if the file lost it.
function sayFieldLost(view: CardHost, typed: string, field: 'title' | 'notes'): void {
	if (missingTyping(view.text, typed, field)) showLostTypingNotice(view.contentEl.win, typed);
	else new Notice(CHANGED_ELSEWHERE_NOTICE);
}

function endCard(view: CardHost, card: Card): void {
	view.card = null;
	if (card.overlay) setGalleryModalInert(view.contentEl, card.overlay, false);
	stopCardTagLine(view);
	closeTagField(view);
	closeTagSheet(view);
	closeRepeatPopover(view);
	closeDateSelector(view);
	view.editing.close();
	card.editor?.destroy();
	card.editor = null;
}

// Raises `contentEl` above sibling view overlays (+ button, selection bar) and marks background
// content inert while a gallery modal dialog is open. On close, `inert` clears immediately while
// `GALLERY_MODAL_OPEN_CLASS` stays until the closing overlay is removed from the DOM.
function setGalleryModalInert(contentEl: HTMLElement, overlay: HTMLElement, open: boolean): void {
	if (open) contentEl.addClass(GALLERY_MODAL_OPEN_CLASS);
	for (const child of Array.from(contentEl.children)) {
		if (child === overlay) continue;
		if (open) child.setAttribute('inert', '');
		else child.removeAttribute('inert');
	}
}

function createCardElement(): HTMLElement {
	const el = createEl('li', { cls: [ITEM_CLASS, CARD_CLASS], attr: { tabindex: -1 } });
	addTickZone(el);
	addHiddenLabel(el.createEl('input', { cls: CHECKBOX_CLASS, type: 'checkbox' }), '');
	const body = el.createDiv({ cls: 'princelists-card-body' });
	body.createEl('textarea', { cls: [FIELD_CLASS, CARD_TITLE_CLASS], attr: { rows: 1, placeholder: 'Title' } });
	body.createDiv({ cls: CARD_NOTES_CLASS });
	// The item's tags, then its buttons together at the row's end, so they keep their places. The
	// buttons follow a row's marks: tags, star, repeat, date.
	const tools = body.createDiv({ cls: CARD_TOOLS_CLASS });
	buildCardTags(tools);
	const buttons = tools.createDiv({ cls: CARD_BUTTONS_CLASS });
	buildTagButton(buttons);
	setIcon(buttons.createEl('button', { cls: CARD_STAR_CLASS, attr: { 'aria-label': 'Add star' } }), 'star');
	buildRepeatButton(buttons);
	buildWhenButton(buttons);
	const actions = buttons.createEl('button', { cls: CARD_ACTIONS_CLASS, attr: { 'aria-label': 'Item actions' } });
	setIcon(actions, 'more-horizontal');
	buildCardReminderNote(body);
	return el;
}

// Filled, as the row's star, while the item has one.
function showStar(cardEl: HTMLElement, starred: boolean): void {
	const star = cardEl.querySelector(`.${CARD_STAR_CLASS}`);
	star?.toggleClass('is-starred', starred);
	star?.setAttribute('aria-label', starred ? 'Remove star' : 'Add star');
}

function rowAt(view: CardHost, line: number | null): ItemRow | null {
	const text = line === null ? undefined : view.lines()[line]?.text;
	return line !== null && text !== undefined && parseItemLine(text) ? itemRow(text, line, new Date(), view.archiveDelay.ms) : null;
}

function isEmptyAt(view: CardHost, line: number): boolean {
	const { lines, model } = view.parse();
	const item = itemAt(model, line);
	return item !== undefined && isEmptyItem(lines, item);
}

// Restores the text from before the insert, or, once the file changed, deletes the item from the
// current text, with no notice for a write refused on the way (spec, "Selecting and adding"). A write
// that failed has said so, and isn't tried again.
async function removeEmptyItem(view: CardHost, file: TFile, pending: TrackedLine, inserted: InsertedItem): Promise<void> {
	const plan = (restore: boolean): Removal | null => {
		if (view.file !== file || pending.line === null) return null;
		try {
			return planRemoval(view.text, contentStartLine(view.text), pending.line, inserted, restore);
		} catch (error) {
			if (!(error instanceof UnsafeEditError)) throw error;
			// The empty item stays.
			new Notice(UNSAFE_EDIT_NOTICE);
			return null;
		}
	};
	const write = (removal: Removal) => writeAction(view, removal.next, removal.expected, null, removal.edit);
	try {
		const first = plan(true);
		if (!first || (await write(first)) !== 'refused') return;
		// A refused restore, or typing since the plan, falls back to deleting the item from the text as
		// it now is. A refused delete with nothing typed since was the file changing elsewhere.
		const restoreTried = first.expected === inserted.textAfter;
		if (!restoreTried && view.text === first.expected) return;
		const second = plan(false);
		if (second) await write(second);
	} finally {
		view.editing.untrack(pending);
		// The card went without its row, and the item may have stayed.
		if (view.file === file) view.render();
	}
}

/** Puts the caret at the end of the open card's notes; does nothing without a card. */
export function focusCardNotesEnd(view: CardHost): void {
	const editor = view.card?.editor;
	if (!editor) return;
	editor.focus();
	editor.dispatch({ selection: { anchor: editor.state.doc.length }, scrollIntoView: true });
}
