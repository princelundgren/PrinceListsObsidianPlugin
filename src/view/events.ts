import type { EditorView } from '@codemirror/view';
import { Platform } from 'obsidian';
import { openAsMarkdown } from '../obsidian/switch';
import { CARD_ACTIONS_CLASS, CARD_STAR_CLASS, closeCard, focusCardNotesEnd, GALLERY_OVERLAY_CLASS, GALLERY_OVERLAY_CLOSE_CLASS, openCard } from './card';
import { repeatClick } from './card-repeat';
import { cardTagsClick } from './card-tags';
import { toggleCardStar } from './card-star';
import { CARD_TOOLS_CLASS } from './card-tools';
import { dateSelectorClick } from './date-selector';
import { COLLAPSE_CLASS } from './collapse';
import { targetOf } from './dom';
import { focusListTitleEnd, TITLE_ROW_CLASS } from './fields';
import { notesText } from './editable-text';
import { onBeforeInput, onChange, onFocusIn, onFocusOut, onInput, onKeyDown } from './field-events';
import { LIST_TAG_BUTTON_CLASS, LIST_TAGS_CLASS, openListTags } from './list-tags';
import { openSortMenu } from './list-sort';
import { ARCHIVED_TOGGLE_CLASS, FILTER_TOGGLE_SELECTOR, SORT_TOGGLE_CLASS, STARRED_TOGGLE_CLASS, toggleStarredOnly } from './filter';
import { barActionAt, FORMAT_BAR_CLASS } from './format';
import type { PrinceListView } from './list-view';
import { showViewMenu } from './menu-press';
import { cancelHoldMenu, showCardMenu, showContextMenu, showHeadingMenu } from './menus';
import { insertNoteLink } from './note-link-modal';
import { handleLinkClick, handleLinkMenu, NOTES_CHECKBOX_SELECTOR, NOTES_DRAWN_CHECKBOX_SELECTOR } from './notes';
import { applyNotesFormat } from './notes-keys';
import { activeTableCellText, hasNotesFocus } from './notes-table';
import { eventInNestedBlock, isInNestedBlock, pathUnder } from './own-rows';
import { showPictureMenu } from './picture-menu';
import { registerPictureEvents } from './pictures';
import { CHECKBOX_CLASS, HEADING_CLASS, ITEM_CLASS, lineOf, OPEN_AS_MARKDOWN_CLASS, TEXT_CLASS, TICK_SELECTOR } from './render-list';
import { fallbackIndexForLine, focusRowOrFallback } from './row-focus';
import { keepTextUnselected, onSelectClick } from './select';
import { stripClick } from './tag-strip';
import { closeTextEditor, openTextEditor } from './text-editor';
import { showTextMenu } from './text-menu';
import { queueTick } from './tick';

// Delegated listeners on the view's own element, and the picture events' capture listeners on the
// document; all go away with the view.
export function registerFieldEvents(view: PrinceListView): void {
	const { contentEl } = view;
	let backdropDown = false;
	view.registerDomEvent(contentEl, 'pointerdown', (evt) => {
		backdropDown = Boolean(targetOf(evt)?.hasClass(GALLERY_OVERLAY_CLASS));
	});
	view.registerDomEvent(contentEl, 'click', (evt) => {
		const startedOnBackdrop = backdropDown;
		backdropDown = false;
		onClick(view, evt, startedOnBackdrop);
	});
	view.registerDomEvent(contentEl, 'mousedown', (evt) => onMouseDown(view, evt));
	view.registerDomEvent(contentEl, 'beforeinput', (evt) => onBeforeInput(view, evt));
	view.registerDomEvent(contentEl, 'input', (evt) => onInput(view, evt));
	view.registerDomEvent(contentEl, 'change', (evt) => onChange(view, evt));
	view.registerDomEvent(contentEl, 'keydown', (evt) => onKeyDown(view, evt));
	view.registerDomEvent(contentEl, 'focusin', (evt) => onFocusIn(view, evt));
	view.registerDomEvent(contentEl, 'focusout', (evt) => onFocusOut(view, evt));
	registerPictureEvents(view);
	swallowClickAfterHold(view, contentEl);
	if (Platform.isDesktop) view.registerDomEvent(contentEl, 'contextmenu', (evt) => onContextMenu(view, evt));
	// In the capture phase, so it is stopped before it reaches a row or bubbles up from one.
	if (Platform.isMobile) view.registerDomEvent(contentEl, 'contextmenu', (evt) => onHoldMenu(view, evt), { capture: true });
}

/**
 * Stops the click that follows a hold on the view's rows from reaching anything in `el`, in the capture
 * phase. For the view's content, and for the selection bar, which a hold can show under the pointer.
 */
export function swallowClickAfterHold(view: PrinceListView, el: HTMLElement): void {
	view.registerDomEvent(el, 'click', (evt) => swallowClick(view, evt), { capture: true });
	// A hold that sent no click must not eat a later tap, nor a right-click with a mouse, which sends no touch.
	view.registerDomEvent(el, 'pointerdown', () => (view.swallowNextClick = false), { capture: true });
}

function onClick(view: PrinceListView, evt: MouseEvent, startedOnBackdrop = false): void {
	const target = targetOf(evt);
	if (!target) return;
	// A list block in the notes acts on its own rows; to the view, a click there is one on the notes. The
	// block's listener has run first and may have redrawn the target, so the path decides.
	if (eventInNestedBlock(view.contentEl, evt)) {
		if (view.card && !pathUnder(view.contentEl, evt).includes(view.card.el)) closeCard(view);
		return;
	}
	if (target.closest(`.${GALLERY_OVERLAY_CLOSE_CLASS}`)) {
		const line = view.selected;
		const fallback = fallbackIndexForLine(view, line);
		closeCard(view);
		focusRowOrFallback(view, line, fallback, false);
		return;
	}
	if (target.hasClass(GALLERY_OVERLAY_CLASS)) {
		if (startedOnBackdrop) closeCard(view);
		return;
	}
	const arrow = target.closest<HTMLElement>(`.${COLLAPSE_CLASS}`);
	if (arrow) {
		const heading = arrow.closest(`.${HEADING_CLASS}`);
		const line = heading ? lineOf(heading) : null;
		if (line !== null) view.collapsed.toggle(line);
		view.render();
		return;
	}
	if (target.closest(`.${ARCHIVED_TOGGLE_CLASS}`)) {
		view.toggleArchived();
		return;
	}
	if (target.closest(`.${STARRED_TOGGLE_CLASS}`)) {
		toggleStarredOnly(view);
		return;
	}
	const sortToggle = target.closest<HTMLElement>(`.${SORT_TOGGLE_CLASS}`);
	if (sortToggle) {
		openSortMenu(view, sortToggle);
		return;
	}
	const listTags = target.closest<HTMLElement>(`.${LIST_TAGS_CLASS}`);
	if (listTags) {
		openListTags(view, listTags);
		return;
	}
	// No button: it hides once focus leaves the title row, so focus returns to the list.
	if (target.closest(`.${LIST_TAG_BUTTON_CLASS}`)) {
		openListTags(view);
		return;
	}
	if (target.hasClass(TITLE_ROW_CLASS)) {
		focusListTitleEnd(view);
		return;
	}
	if (stripClick(view, target)) return;
	if (handleLinkClick(view.app, view.sourcePath, evt, target)) return;
	if (onSelectClick(view, evt, target)) return;
	// The room the card's hidden format bar keeps is part of its notes.
	if (target.hasClass(FORMAT_BAR_CLASS) && view.card?.el.contains(target) && !hasNotesFocus(view.card.editor)) {
		focusCardNotesEnd(view);
		return;
	}
	const action = barActionAt(target);
	if (action) {
		const editor = barEditor(view, target);
		if (!editor) return;
		if (action === 'noteLink') insertNoteLink(view, activeTableCellText(editor) ?? notesText(view, editor));
		else applyNotesFormat(editor, action);
		return;
	}
	if (target.closest(`.${OPEN_AS_MARKDOWN_CLASS}`)) {
		if (view.file) void openAsMarkdown(view.leaf, view.file);
		return;
	}
	const notesBox = target.closest<HTMLInputElement>(NOTES_CHECKBOX_SELECTOR);
	// The notes editor ticks the boxes it draws.
	if (notesBox?.matches(NOTES_DRAWN_CHECKBOX_SELECTOR)) return;
	if (notesBox) {
		// Any other rendered box, as in a title, is disabled, but an embed can render more after that.
		// They would tick on screen and save nothing.
		evt.preventDefault();
		return;
	}
	const tickTarget = target.closest(TICK_SELECTOR);
	// While a card is open, another row's zone closes the card, as empty space does; checkboxes and the card's own zone tick.
	if (tickTarget && (!view.card || tickTarget.matches(`.${CHECKBOX_CLASS}`) || view.card.el.contains(tickTarget))) {
		// The box shows what the file holds: it changes once the write lands, not while a tap waits.
		// It only ticks: it never opens or closes a card (spec, "Ticking").
		evt.preventDefault();
		const row = tickTarget.closest<HTMLElement>(`.${ITEM_CLASS}`);
		if (row) queueTick(view, row);
		return;
	}
	if (view.card?.el.contains(target)) {
		if (cardTagsClick(view, target) || repeatClick(view, target) || dateSelectorClick(view, target)) return;
		if (target.closest(`.${CARD_STAR_CLASS}`)) {
			toggleCardStar(view);
			return;
		}
		const actions = target.closest<HTMLElement>(`.${CARD_ACTIONS_CLASS}`);
		if (actions) showCardMenu(view, actions);
		return;
	}
	if (view.card?.overlay?.contains(target)) return;
	// A link in it followed above; anywhere else it opens its editor, closing an open card.
	const textEl = target.closest<HTMLElement>(`.${TEXT_CLASS}`);
	if (textEl) {
		openTextEditor(view, textEl);
		return;
	}
	// Anything else is a click elsewhere, which only closes an open card (spec, "Selecting and adding"), or
	// a text's editor that focus left the view from, so no blur closed it.
	if (view.textEditor && !view.textEditor.el.contains(target)) {
		closeTextEditor(view, null);
		return;
	}
	if (view.card) {
		closeCard(view);
		return;
	}
	const row = target.closest(`.${ITEM_CLASS}`);
	const line = row ? lineOf(row) : null;
	if (line !== null) {
		// On desktop typing goes straight into the title; on mobile, phones and tablets, a tap doesn't
		// raise the keyboard.
		openCard(view, line, !Platform.isMobile);
		return;
	}
	if (Platform.isMobile) showHeadingMenu(view, evt, target);
}

// The notes editor whose format bar `target` is on: the open card's, the list note's or the open text's.
function barEditor(view: PrinceListView, target: HTMLElement): EditorView | null {
	if (view.card?.el.contains(target)) return view.card.editor;
	if (view.textEditor?.el.contains(target)) return view.textEditor.editor;
	return view.listNoteEl?.contains(target) ? view.listNoteEditor : null;
}

// A press anywhere on the format bar, between its buttons too, would take focus from the notes
// editor, which ends its visit, as one on the filter field's toggles would take it from the field.
function keepFieldFocused(evt: MouseEvent): void {
	if (targetOf(evt)?.closest(`.${FORMAT_BAR_CLASS}, ${FILTER_TOGGLE_SELECTOR}`)) evt.preventDefault();
}

// The list's title is only as wide as its text, so a press beside it lands on its line: the click
// that follows puts the caret in the title, and the field that has focus keeps it until then.
function keepFocusBesideTitle(evt: MouseEvent): void {
	const target = targetOf(evt);
	if (target?.hasClass(TITLE_ROW_CLASS)) evt.preventDefault();
	// The title keeps focus until the click, so the button it shows stays to take it.
	if (target?.closest(`.${LIST_TAG_BUTTON_CLASS}`)) evt.preventDefault();
}

// Leaving the notes draws the caret's line as it reads, a link as its label, so a press on the card's
// buttons that took focus could pull them from under the pointer before the click. The notes keep
// focus through the click. A phone's tap lowers the keyboard for the date selector.
function keepNotesFocused(view: PrinceListView, evt: MouseEvent): void {
	if (Platform.isMobile || !hasNotesFocus(view.card?.editor)) return;
	if (targetOf(evt)?.closest(`.${CARD_TOOLS_CLASS}`)) evt.preventDefault();
}

function onMouseDown(view: PrinceListView, evt: MouseEvent): void {
	keepFieldFocused(evt);
	keepNotesFocused(view, evt);
	keepFocusBesideTitle(evt);
	keepTextUnselected(view, evt);
}

function onContextMenu(view: PrinceListView, evt: MouseEvent): void {
	const target = targetOf(evt);
	if (!target || isInNestedBlock(view.contentEl, target)) return;
	if (showPictureMenu(view, evt, target) || handleLinkMenu(view.app, view.sourcePath, evt, target, (menu, show) => showViewMenu(view, menu, show)) || showTextMenu(view, evt, target)) return;
	showContextMenu(view, evt, target);
}

function onHoldMenu(view: PrinceListView, evt: MouseEvent): void {
	const target = targetOf(evt);
	if (target) cancelHoldMenu(view, evt, target);
}

function swallowClick(view: PrinceListView, evt: MouseEvent): void {
	if (!view.swallowNextClick) return;
	view.swallowNextClick = false;
	evt.preventDefault();
	evt.stopPropagation();
}
