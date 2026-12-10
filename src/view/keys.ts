import { Platform, Scope, type Modifier } from 'obsidian';
import type { Format } from '../core/format';
import { modKeyName } from '../core/key-name';
import { isListText } from '../obsidian/marker';
import { isInCardOverlay } from './card-host';
import { isInRepeatPopover } from './card-repeat';
import { isInDateSelector } from './date-selector';
import { isTextField, targetOf } from './dom';
import { openFilter } from './filter';
import { applyFormat } from './format';
import { copyFromKeyboard, cutFromKeyboard, pasteFromKeyboard } from './clipboard-keys';
import { duplicateFromKeyboard, selectAllFromKeyboard } from './keyboard-nav';
import { focusRowAt, NAV_ROW_SELECTOR, syncRovingTabIndex } from './row-focus';
import type { PrinceListView } from './list-view';
import { eventInDrawnListBlock } from './notes-blocks';
import { ownClosest } from './own-rows';
import { lineOf } from './render-list';
import { HEADING_CLASS, ITEM_CLASS } from './row-classes';
import { clearSelection, extendSelection, focusList, newItemBelowSelection } from './select';
import { isInTagsPopover } from './tags-popover';
import { redoKey, undoKey } from './undo';

const ADD_KEY = 'Enter';

/** The add key's name on this platform, as "Cmd+Enter", or null on mobile. */
export const ADD_KEY_NAME = modKeyName(Platform, ADD_KEY);

const FIND_KEY = 'f';

/** The find key's name on this platform, as "Cmd+F", or null on mobile. */
export const FIND_KEY_NAME = modKeyName(Platform, FIND_KEY.toUpperCase());

const ARCHIVED_KEY = 'A';

/** The show-archived key's name on this platform, as "Cmd+Shift+A", or null on mobile. */
export const ARCHIVED_KEY_NAME = modKeyName(Platform, `Shift+${ARCHIVED_KEY}`);

// The view's own keys, which apply only while the list has focus, so none is a default hotkey.
export function registerListKeys(view: PrinceListView): void {
	const scope = new Scope(view.app.scope);
	view.scope = scope;
	// A key in a list block drawn in the notes, on the drawn block itself too, is the block's, as in a
	// note: returning true leaves the key's default in place, where false would prevent it.
	const register = (modifiers: Modifier[], key: string, func: (evt: KeyboardEvent) => boolean): void => {
		scope.register(modifiers, key, (evt) => eventInDrawnListBlock(view.contentEl, evt) || func(evt));
	};
	register(['Mod'], 'z', (evt) => undoKey(view, evt));
	register(['Mod', 'Shift'], 'z', (evt) => redoKey(view, evt));
	// In every field too, a card's included, as "+" would. In a note that isn't a list, the key is Obsidian's.
	register(['Mod'], ADD_KEY, () => {
		if (!isListText(view.text)) return true;
		newItemBelowSelection(view);
		return false;
	});
	// Not in a field, where Shift+Up and Shift+Down keep selecting text, nor in a popover, whose
	// controls take arrow keys.
	register(['Shift'], 'ArrowUp', (evt) => isInSelectBlock(view, evt) || !extendSelectionAndSync(view, -1));
	register(['Shift'], 'ArrowDown', (evt) => isInSelectBlock(view, evt) || !extendSelectionAndSync(view, 1));
	register(['Shift'], 'ArrowLeft', (evt) => !view.isGallery?.() || isInSelectBlock(view, evt) || !extendSelectionAndSync(view, -1));
	register(['Shift'], 'ArrowRight', (evt) => !view.isGallery?.() || isInSelectBlock(view, evt) || !extendSelectionAndSync(view, 1));
	register(['Mod'], 'a', (evt) => selectAllFromKeyboard(view, evt));
	register(['Mod'], 'c', (evt) => copyFromKeyboard(view, evt));
	register(['Mod'], 'x', (evt) => cutFromKeyboard(view, evt));
	register(['Mod'], 'v', (evt) => pasteFromKeyboard(view, evt));
	register(['Mod'], 'd', (evt) => duplicateFromKeyboard(view, evt));
	// In the scope, so the Escape that closes an open menu or modal, whose scope is on top, keeps the selection.
	// The scope sees a key before any element does, so it passes the Escape the tag popover closes on.
	register([], 'Escape', (evt) => evt.isComposing || isInField(evt) || isInCard(view, evt) || isInTagsPopover(view, targetOf(evt)) || !clearSelectionToRow(view));
	// Only while the list has focus: elsewhere Cmd+F stays Obsidian's search.
	register(['Mod'], FIND_KEY, () => {
		if (!isListText(view.text)) return true;
		openFilter(view);
		return false;
	});
	// As the archived toggle does, in every field too. In a note that isn't a list, the key is Obsidian's.
	register(['Mod', 'Shift'], ARCHIVED_KEY, () => {
		if (!isListText(view.text)) return true;
		view.toggleArchived();
		return false;
	});
	// In the card's title, as in a note; the notes editor has its own. Anywhere else the key is Obsidian's.
	register(['Mod'], 'b', (evt) => formatKey(view, evt, 'bold'));
	register(['Mod'], 'i', (evt) => formatKey(view, evt, 'italic'));
	register(['Mod'], 'k', (evt) => formatKey(view, evt, 'link'));
}

function formatKey(view: PrinceListView, evt: KeyboardEvent, format: Format): boolean {
	const field = targetOf(evt);
	if (!field?.instanceOf(HTMLTextAreaElement)) return true;
	if (!view.card?.el.contains(field)) return true;
	applyFormat(field, format);
	return false;
}

function isInCard(view: PrinceListView, evt: KeyboardEvent): boolean {
	return Boolean(view.card?.overlay?.isConnected) || isInCardOverlay(view.card, targetOf(evt));
}

function isInField(evt: KeyboardEvent): boolean {
	return isTextField(targetOf(evt));
}

function isInSelectBlock(view: PrinceListView, evt: KeyboardEvent): boolean {
	const target = targetOf(evt);
	return (
		evt.isComposing ||
		Boolean(view.shownMenu) ||
		Boolean(view.addMenu?.isOpen()) ||
		isInField(evt) ||
		isInDateSelector(view, target) ||
		isInRepeatPopover(view, target) ||
		isInTagsPopover(view, target)
	);
}

export function extendSelectionAndSync(view: PrinceListView, step: 1 | -1): boolean {
	if (!view.card && view.selection.size === 0) {
		const active = view.contentEl.doc.activeElement;
		const row = active?.instanceOf(HTMLElement) ? ownClosest(view.listScrollEl, active, NAV_ROW_SELECTOR) : null;
		const line = row && (row.hasClass(ITEM_CLASS) || row.hasClass(HEADING_CLASS)) ? lineOf(row) : null;
		if (line !== null) view.selection.setAnchor(line);
	}
	if (!extendSelection(view, step, false)) return false;
	const far = view.selection.farEndLine;
	if (far === null || !focusRowAt(view, far, false)) {
		focusList(view);
		syncRovingTabIndex(view);
	}
	return true;
}

function clearSelectionToRow(view: PrinceListView): boolean {
	const anchor = view.selection.anchor;
	if (!clearSelection(view)) return false;
	if (anchor !== null) focusRowAt(view, anchor, false);
	return true;
}
