import { Keymap } from 'obsidian';
import { addItem, addItemBelowCard, hasNoItems } from './add-button';
import { CARD_TITLE_CLASS, cardTitleBlur, cardTitleInput, closeCard, dismissCard } from './card';
import { isInCardOverlay } from './card-host';
import { escapeRepeatPopover, closeRepeatPopover, isInRepeatPopover, repeatInput, saveRepeat } from './card-repeat';
import { closeTagField, escapeTagField } from './card-tags';
import { dateSelectorChange, dateSelectorFocusOut, escapeDateSelector, isDateSelectorTime, isInDateSelector, writeDateSelectorTime } from './date-selector';
import { beginListTitle, commitListTitle, keepOneLine, TITLE_CLASS } from './fields';
import { filterKeyDown } from './filter';
import { afterFieldInput, beforeFieldInput, endFieldHistory, startFieldHistory, stepField } from './field-undo';
import { HEADING_FIELD_CLASS, headingFieldBlur, headingFieldKey } from './heading-field';
import { handleRowKeyDown } from './keyboard-nav';
import { fallbackIndexForLine, focusRowOrFallback, NAV_ROW_SELECTOR, syncRovingTabIndex } from './row-focus';
import type { PrinceListView } from './list-view';
import { monthGridKeyDown } from './month-grid';
import { eventInDrawnListBlock } from './notes-blocks';
import { ownClosest, pathUnder } from './own-rows';
import { closeTextEditor } from './text-editor';

export function onChange(view: PrinceListView, evt: Event): void {
	repeatInput(view, evt);
	dateSelectorChange(view, evt);
}

// A card field undoes from its own history. Elsewhere the page has one undo history, so Cmd+Z in one
// field can reach typing in a field without focus, which nothing would save. That undo's beforeinput
// targets the other field while focus is still in this one (observed in Obsidian 1.14.4 on macOS);
// focus moves only with its input event.
export function onBeforeInput(view: PrinceListView, evt: InputEvent): void {
	const focused = view.contentEl.doc.activeElement;
	const field = focused?.instanceOf(HTMLTextAreaElement) ? focused : null;
	const isHistory = evt.inputType === 'historyUndo' || evt.inputType === 'historyRedo';
	if (!isHistory) {
		if (field && evt.target === field) beforeFieldInput(field, evt.inputType);
	} else if (field && stepField(field, evt.inputType === 'historyUndo' ? 'undo' : 'redo')) {
		evt.preventDefault();
	} else if (evt.target !== focused) {
		evt.preventDefault();
	}
}

// The `input` event is typed as a plain Event, without Obsidian's targetNode, so the field is found
// among the view's own few textareas.
export function onInput(view: PrinceListView, evt: Event): void {
	repeatInput(view, evt);
	const target = Array.from(view.contentEl.querySelectorAll('textarea')).find((field) => field === evt.target);
	if (!target) return;
	if (target.hasClass(CARD_TITLE_CLASS)) cardTitleInput(view, target);
	else if (target.hasClass(TITLE_CLASS) || target.hasClass(HEADING_FIELD_CLASS)) keepOneLine(target);
	afterFieldInput(target);
}

export function onKeyDown(view: PrinceListView, evt: KeyboardEvent): void {
	const target = evt.targetNode;
	// A key that confirms an input method's composition isn't the user's Enter or Escape. One in a list
	// block in the notes, such as Escape in its title field, is the block's.
	if (evt.isComposing || !target?.instanceOf(HTMLElement) || eventInDrawnListBlock(view.contentEl, evt)) return;
	const grid = view.datePopover?.controls.grid;
	if (grid?.el.contains(target) && monthGridKeyDown(grid, evt)) return;
	if (evt.key === 'Tab' && !evt.defaultPrevented && view.card?.overlay?.isConnected) {
		if (trapOverlayTab(view.card.overlay, target, evt.shiftKey)) {
			evt.preventDefault();
			return;
		}
	}
	if (evt.key === 'Escape' && !evt.defaultPrevented) {
		if (target === view.filterField?.inputEl) {
			filterKeyDown(view, evt);
		} else if (target === view.tagField?.input) {
			evt.preventDefault();
			escapeTagField(view);
		} else if (isInRepeatPopover(view, target)) {
			evt.preventDefault();
			escapeRepeatPopover(view);
		} else if (isInDateSelector(view, target)) {
			evt.preventDefault();
			escapeDateSelector(view);
		} else if (isInCardOverlay(view.card, target) || view.card?.overlay?.isConnected) {
			evt.preventDefault();
			const line = view.selected;
			const fallback = fallbackIndexForLine(view, line);
			closeCard(view);
			focusRowOrFallback(view, line, fallback, false);
		} else if (view.textEditor?.el.contains(target)) {
			evt.preventDefault();
			const line = view.textEditor.at?.line ?? null;
			const fallback = fallbackIndexForLine(view, line);
			closeTextEditor(view, null);
			focusRowOrFallback(view, line, fallback, false);
		} else if (target.hasClass(HEADING_FIELD_CLASS)) {
			evt.preventDefault();
			headingFieldKey(view, target, 'Escape');
		} else if (target.instanceOf(HTMLTextAreaElement) && target.hasClass(TITLE_CLASS)) {
			// Cancels: the blur that follows finds the name unchanged.
			target.value = view.listTitle?.before ?? target.value;
			target.blur();
		}
	} else if (evt.key === 'Enter') {
		// Cmd+Enter is the view's own key, which adds an item, so it doesn't also close a card.
		if (Keymap.isModifier(evt, 'Mod')) return;
		// A title or heading is one line, so Enter writes no line break.
		if (target.instanceOf(HTMLInputElement) && isInRepeatPopover(view, target)) {
			evt.preventDefault();
			saveRepeat(view);
		} else if (isDateSelectorTime(view, target)) {
			evt.preventDefault();
			writeDateSelectorTime(view);
		} else if (target.hasClass(CARD_TITLE_CLASS)) {
			evt.preventDefault();
			if (evt.shiftKey) {
				addItemBelowCard(view);
			} else {
				const line = view.selected;
				const fallback = fallbackIndexForLine(view, line);
				closeCard(view);
				focusRowOrFallback(view, line, fallback, false);
			}
		} else if (target.hasClass(HEADING_FIELD_CLASS)) {
			evt.preventDefault();
			headingFieldKey(view, target, 'Enter');
		} else if (target.hasClass(TITLE_CLASS)) {
			evt.preventDefault();
			const firstItem = hasNoItems(view);
			// Renames, and the first item waits for that on the write queue.
			target.blur();
			if (firstItem) addItem(view, 'first');
		} else {
			handleRowKeyDown(view, evt);
		}
	} else {
		handleRowKeyDown(view, evt);
	}
}

// A list block's title field in the notes keeps the browser's undo, as in a note: with no history of
// its own, the view's beforeinput, input and focusout listeners leave it be.
export function onFocusIn(view: PrinceListView, evt: FocusEvent): void {
	const target = evt.targetNode;
	if (!target?.instanceOf(HTMLElement) || eventInDrawnListBlock(view.contentEl, evt)) return;
	if (!target.instanceOf(HTMLTextAreaElement)) {
		const row = ownClosest(view.listScrollEl, target, NAV_ROW_SELECTOR);
		if (row) syncRovingTabIndex(view, row);
		return;
	}
	if (view.card?.el.contains(target)) startFieldHistory(target);
	if (target.hasClass(CARD_TITLE_CLASS) && view.card?.el.contains(target)) view.editing.focusTitle();
	else if (target.hasClass(TITLE_CLASS)) beginListTitle(view, target);
}

// Each field ends its session when it loses focus. Removing a focused field may not fire this, so
// whatever removes one ends its session itself first.
export function onFocusOut(view: PrinceListView, evt: FocusEvent): void {
	const target = evt.targetNode;
	if (!target?.instanceOf(HTMLElement)) return;
	// FocusEvent types it as an EventTarget; between elements it is an Element or null.
	const related = evt.relatedTarget as Node | null;
	const focusing = related?.instanceOf(HTMLElement) ? related : null;
	const card = view.card;
	// From the path: closing a list block's title field in the card's notes removes the field first.
	const inCard = card !== null && pathUnder(view.contentEl, evt).includes(card.el);
	if (target.instanceOf(HTMLTextAreaElement)) {
		endFieldHistory(target);
		// Moving to another window or app doesn't leave the list title or the heading field: they keep
		// focus, which comes back to them on return, and commit when they lose it in the window.
		const inWindow = target.doc.hasFocus();
		if (inCard && target.hasClass(CARD_TITLE_CLASS)) cardTitleBlur(view, target);
		else if (target.hasClass(TITLE_CLASS) && inWindow) commitListTitle(view, target);
		else if (target.hasClass(HEADING_FIELD_CLASS) && inWindow) headingFieldBlur(view, target);
	}
	// Switching to another app leaves the tag field open, as it leaves the list's title field.
	if (target === view.tagField?.input && !view.tagField.el.contains(focusing) && target.doc.hasFocus()) closeTagField(view);
	// The same for the repeat popover, which holds several controls.
	if (isInRepeatPopover(view, target) && !isInRepeatPopover(view, focusing) && target.doc.hasFocus()) closeRepeatPopover(view);
	dateSelectorFocusOut(view, target, focusing);
	// A card whose item an outside change took closes once focus leaves it.
	if (card && inCard && card.lostAt !== null && !card.el.contains(focusing)) dismissCard(view);
}

const OVERLAY_FOCUSABLE_SELECTOR = [
	'a[href]',
	'button:not([disabled])',
	'input:not([disabled]):not([type="hidden"])',
	'select:not([disabled])',
	'textarea:not([disabled])',
	'[contenteditable="true"]',
	'[tabindex]:not([tabindex="-1"])',
].join(', ');

// Keeps Tab / Shift+Tab cycling within the open gallery modal dialog.
function trapOverlayTab(overlay: HTMLElement, target: HTMLElement, shift: boolean): boolean {
	const win = overlay.win;
	const focusable = Array.from(overlay.querySelectorAll<HTMLElement>(OVERLAY_FOCUSABLE_SELECTOR)).filter((el) =>
		isVisibleInOverlay(el, overlay, win),
	);
	if (focusable.length === 0) return false;
	const first = focusable[0]!;
	const last = focusable[focusable.length - 1]!;
	const inside = overlay.contains(target);
	if (shift) {
		if (!inside || target === first || !focusable.includes(target)) {
			last.focus();
			return true;
		}
	} else if (!inside || target === last) {
		first.focus();
		return true;
	}
	return false;
}

function isVisibleInOverlay(el: HTMLElement, overlay: HTMLElement, win: Window): boolean {
	if (el.tabIndex < 0 || el.closest('[hidden], [inert]')) return false;
	if (win.getComputedStyle(el).visibility === 'hidden') return false;
	for (let cur: HTMLElement | null = el; cur && cur !== overlay; cur = cur.parentElement) {
		if (win.getComputedStyle(cur).display === 'none') return false;
	}
	return true;
}
