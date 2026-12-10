import { Menu } from 'obsidian';
import { NEW_ITEM_ICON } from '../constants';
import type { TrackedLine } from '../core/editing';
import type { PlacesBelow } from '../core/group-menu';
import { itemAt, textBlockAt, type Section } from '../core/parse';
import { isListText } from '../obsidian/marker';
import { addItem } from './add-button';
import { CARD_ACTIONS_CLASS, CARD_CLASS, isNewEmptyItem } from './card';
import { deleteItemAt, deleteTextAt } from './delete';
import { NOTE_CLASS } from './fields';
import { addHeading } from './heading-field';
import { addItemClipAndMoveEntries, addTextClipEntries } from './item-clip-menu';
import { itemQuickMenu } from './item-quick-menu';
import type { PrinceListView } from './list-view';
import { atLine, onMenuHide, trackWhileShown } from './menu-anchor';
import { showViewMenu } from './menu-press';
import { NOTES_CODEMIRROR_CLASS } from './notes-editor';
import { ownElements } from './own-rows';
import { HEADING_CLASS, ITEM_CLASS, lineOf, TEXT_CLASS } from './render-list';
import { fallbackIndexForLine, focusRowOrFallback } from './row-focus';
import { openRowTags } from './row-tags';
import { addSelectEntry, editItemInMarkdown, headingMenu, listMenu } from './section-menus';
import { SELECTED_CLASS } from './select';
import { addGroupEntries, duplicateItems, duplicateText } from './selection-menu';
import { openNewText, TEXT_ICON } from './text-editor';

const MENU_TARGET_CLASS = 'princelists-menu-target';

// What a row's insert entries do: where each new row goes after the row on a line.
interface RowInserts {
	places: (line: number) => PlacesBelow;
}

const AFTER_ITEM: RowInserts = {
	places: (line) => ({ item: { after: line }, text: { afterItem: line }, heading: { afterItem: line } }),
};

const AFTER_TEXT: RowInserts = {
	places: (line) => ({ item: { afterText: line }, text: { afterText: line }, heading: { afterText: line } }),
};

// A row's New item below, New text below and New heading below (spec, "Item actions"; text design, "Adding and deleting").
function addInsertEntries(view: PrinceListView, anchor: TrackedLine, menu: Menu, inserts: RowInserts): void {
	menu.addItem((entry) =>
		entry
			.setTitle('New item below')
			.setIcon(NEW_ITEM_ICON)
			.onClick(atLine(anchor, (line) => addItem(view, inserts.places(line).item))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('New text below')
			.setIcon(TEXT_ICON)
			.onClick(atLine(anchor, (line) => openNewText(view, inserts.places(line).text))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('New heading below')
			.setIcon('heading')
			.onClick(atLine(anchor, (line) => addHeading(view, inserts.places(line).heading))),
	);
	menu.addSeparator();
}

function addEditInMarkdownEntry(view: PrinceListView, anchor: TrackedLine, menu: Menu): void {
	menu.addItem((entry) =>
		entry
			.setTitle('Edit in Markdown')
			.setIcon('file-text')
			.onClick(atLine(anchor, (line) => editItemInMarkdown(view, line))),
	);
	menu.addSeparator();
}

// Edit in Markdown and Delete item: the tail of both closed-row and open-card item menus.
function itemMenu(view: PrinceListView, anchor: TrackedLine, menu: Menu): void {
	addEditInMarkdownEntry(view, anchor, menu);
	menu.addItem((entry) =>
		entry
			.setTitle('Delete item')
			.setIcon('trash-2')
			.onClick(atLine(anchor, (line) => deleteItemAt(view, line))),
	);
}

// Opens a row's, heading's, text's or selection's menu anchored below `rowEl` for keyboard triggers
// (Shift+F10 / ContextMenu), highlighting it while shown and restoring focus when dismissed.
export function openRowMenuAt(view: PrinceListView, rowEl: HTMLElement): boolean {
	let deferred = false;
	const file = view.file;
	const line = lineOf(rowEl);
	const fallback = fallbackIndexForLine(view, line);
	const tracked = line === null ? null : view.editing.track(line);
	const restoreFocus = () => {
		const targetLine = tracked?.line ?? null;
		if (tracked) view.editing.untrack(tracked);
		if (view.viewClosed || view.file !== file) return;
		const doc = view.contentEl.doc;
		const active = doc.activeElement;
		// Only restore if focus fell back to the page, the scroll container or a detached element;
		// a menu action that opened a field, popover (on containerEl) or modal (on body) keeps focus.
		const fellBack = !active || !active.isConnected || active === doc.body || active === view.listScrollEl;
		if (!fellBack) return;
		focusRowOrFallback(view, targetLine, fallback, false);
	};
	const menu = menuAt(view, rowEl, (register) => {
		deferred = true;
		register(restoreFocus);
	});
	if (!menu) {
		if (tracked) view.editing.untrack(tracked);
		return false;
	}
	markWhileShown(rowEl, menu);
	onMenuHide(menu, () => {
		if (!deferred) restoreFocus();
	});
	const { left, bottom, width } = rowEl.getBoundingClientRect();
	showViewMenu(view, menu, () => menu.showAtPosition({ x: left, y: bottom, width, overlap: true }, rowEl.doc));
	return true;
}

// A right-click on desktop: a row's, a heading's or a text's menu, else the list's. A field and the
// notes have a menu of their own, and the list note gets none of the list's.
export function showContextMenu(view: PrinceListView, evt: MouseEvent, target: HTMLElement): void {
	if (view.card?.overlay?.contains(target) && !view.card.el.contains(target)) return;
	if (target.closest(`textarea, input:not([type="checkbox"]), .${NOTES_CODEMIRROR_CLASS}, .${NOTE_CLASS}`)) return;
	const rowMenu = menuAt(view, target);
	const menu = rowMenu ?? backgroundMenu(view, evt);
	if (!menu) return;
	evt.preventDefault();
	if (rowMenu) markWhileShown(target, rowMenu);
	showViewMenu(view, menu, () => menu.showAtMouseEvent(evt));
}

// Marks the right-clicked row, heading or text while its own menu shows, more lightly than a selected
// row: Select in the menu selects it, and a selected row's menu is the selection's, so it isn't marked.
function markWhileShown(target: HTMLElement, menu: Menu): void {
	const rowEl = target.closest<HTMLElement>(`.${ITEM_CLASS}, .${HEADING_CLASS}, .${TEXT_CLASS}`);
	if (!rowEl || rowEl.hasClass(CARD_CLASS) || rowEl.hasClass(SELECTED_CLASS)) return;
	rowEl.addClass(MENU_TARGET_CLASS);
	onMenuHide(menu, () => rowEl.removeClass(MENU_TARGET_CLASS));
}

// Obsidian makes a contextmenu on mobile after a still hold, and holding a row, a heading or a text
// opens no menu (spec, "Touch on mobile"). The view's listener cancels it in the capture phase. WebKit
// still sends a click when the finger lifts, which the view swallows.
export function cancelHoldMenu(view: PrinceListView, evt: MouseEvent, target: HTMLElement): void {
	if (target.closest(`textarea, .${NOTES_CODEMIRROR_CLASS}`) || !target.closest(`.${ITEM_CLASS}, .${HEADING_CLASS}, .${TEXT_CLASS}`)) return;
	evt.preventDefault();
	evt.stopPropagation();
	view.swallowNextClick = true;
}

// A tap on a heading on mobile. True when it opened the heading's menu.
export function showHeadingMenu(view: PrinceListView, evt: MouseEvent, target: HTMLElement): boolean {
	const heading = target.closest<HTMLElement>(`.${HEADING_CLASS}`);
	const menu = heading ? menuAt(view, heading) : null;
	if (menu) showViewMenu(view, menu, () => menu.showAtMouseEvent(evt));
	return menu !== null;
}

// The open card's ⋯, opening below the button.
export function showCardMenu(view: PrinceListView, button: HTMLElement): void {
	const line = view.selected;
	const item = line === null ? undefined : itemAt(view.parse().model, line);
	if (!item) return;
	const menu = new Menu();
	const anchor = trackWhileShown(view, item.titleLine, menu);
	if (!isNewEmptyItem(view, item.titleLine)) {
		addItemClipAndMoveEntries(view, anchor, menu, button, {
			isOpenCard: true,
			onDuplicate: (itemLine) => duplicateItems(view, [itemLine]),
		});
	}
	itemMenu(view, anchor, menu);
	const { left, bottom, width } = button.getBoundingClientRect();
	showViewMenu(view, menu, () => menu.showAtPosition({ x: left, y: bottom, width, overlap: true, left: true }, button.doc));
}

function menuAt(view: PrinceListView, target: HTMLElement, onDeferFocus?: (register: (cb: () => void) => void) => void): Menu | null {
	const textEl = target.closest<HTMLElement>(`.${TEXT_CLASS}`);
	if (textEl) return textMenu(view, textEl, onDeferFocus);
	const row = target.closest<HTMLElement>(`.${ITEM_CLASS}`);
	const heading = row ? null : target.closest(`.${HEADING_CLASS}`);
	const line = row ? lineOf(row) : heading ? lineOf(heading) : null;
	if (line === null) return null;
	if (view.selection.linesWith(line)) {
		const menu = new Menu();
		addGroupEntries(view, menu, undefined, onDeferFocus);
		return menu;
	}
	const { model } = view.parse();
	const item = row ? itemAt(model, line) : undefined;
	const section = heading ? model.sections.find((s) => s.headingLine === line) : undefined;
	if (!item && !section) return null;
	const menu = new Menu();
	if (item && row) {
		const anchor = trackWhileShown(view, item.titleLine, menu);
		// The open card has buttons and its own ways for the rest, so it gets what its ⋯ has.
		if (!row.classList.contains(CARD_CLASS)) {
			addSelectEntry(view, anchor, menu);
			itemQuickMenu(view, item, row, anchor, menu, (tagLine) => openRowTags(view, tagLine));
			addInsertEntries(view, anchor, menu, AFTER_ITEM);
			addItemClipAndMoveEntries(view, anchor, menu, row, {
				onDuplicate: (itemLine) => duplicateItems(view, [itemLine]),
				onDeferFocus,
			});
		} else if (!isNewEmptyItem(view, item.titleLine)) {
			const cardAnchor = row.querySelector<HTMLElement>(`.${CARD_ACTIONS_CLASS}`) ?? row;
			addItemClipAndMoveEntries(view, anchor, menu, cardAnchor, {
				isOpenCard: true,
				onDuplicate: (itemLine) => duplicateItems(view, [itemLine]),
			});
		}
		itemMenu(view, anchor, menu);
	} else if (section) {
		headingMenu(view, model, section, menu, onDeferFocus);
	}
	return menu;
}

// A text's own menu: an item's entries that fit a text, with Delete text.
function textMenu(view: PrinceListView, textEl: HTMLElement, onDeferFocus?: (register: (cb: () => void) => void) => void): Menu | null {
	const line = lineOf(textEl);
	if (line === null || !textBlockAt(view.parse().model, line)) return null;
	const menu = new Menu();
	const anchor = trackWhileShown(view, line, menu);
	addInsertEntries(view, anchor, menu, AFTER_TEXT);
	addTextClipEntries(view, anchor, menu, (start) => duplicateText(view, start), onDeferFocus);
	addEditInMarkdownEntry(view, anchor, menu);
	menu.addItem((entry) =>
		entry
			.setTitle('Delete text')
			.setIcon('trash-2')
			.onClick(atLine(anchor, (start) => deleteTextAt(view, start))),
	);
	return menu;
}

function backgroundMenu(view: PrinceListView, evt: MouseEvent): Menu | null {
	if (!isListText(view.text)) return null;
	const { model } = view.parse();
	let section = model.sections[0] as Section;
	for (const heading of ownElements(view.contentEl, `.${HEADING_CLASS}`)) {
		if (heading.getBoundingClientRect().top > evt.clientY) break;
		const line = lineOf(heading);
		if (line !== null) section = model.sections.find((s) => s.headingLine === line) ?? section;
	}
	const menu = new Menu();
	listMenu(view, model, section, menu);
	return menu;
}
