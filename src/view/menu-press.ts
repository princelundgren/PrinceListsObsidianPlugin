import type { Menu } from 'obsidian';
import type { CardHost } from './card-host';
import { onMenuHide } from './menu-anchor';

const openMenusByDoc = new WeakMap<Document, Set<Menu>>();

/** Whether any view or embedded block in `doc` currently has an open menu shown via `showViewMenu`. */
export function hasOpenViewMenu(doc: Document): boolean {
	return (openMenusByDoc.get(doc)?.size ?? 0) > 0;
}

/** Shows `menu` with `show`, and records it as the view's shown menu until it hides. */
export function showViewMenu(view: CardHost, menu: Menu, show: () => void): void {
	const doc = view.contentEl.doc;
	let open = openMenusByDoc.get(doc);
	if (!open) {
		open = new Set();
		openMenusByDoc.set(doc, open);
	}
	open.add(menu);
	view.shownMenu = menu;
	onMenuHide(menu, () => {
		openMenusByDoc.get(doc)?.delete(menu);
		// Showing another menu hides this one after the other is recorded.
		if (view.shownMenu === menu) view.shownMenu = null;
	});
	show();
}

/** Hides `view`'s open menu, if any, and clears its document tracking entry. */
export function hideViewMenu(view: CardHost): void {
	const menu = view.shownMenu;
	if (!menu) return;
	view.shownMenu = null;
	openMenusByDoc.get(view.contentEl.doc)?.delete(menu);
	menu.hide();
}

/**
 * A primary press in the list while one of the view's menus shows only closes the menu, as a press
 * outside an open card only closes the card (spec, "Selecting and adding"): it opens, ticks, selects
 * and drags nothing, and its click is held back. Obsidian closes the menu on the press's mousedown, after
 * these run in the capture phase.
 */
export function registerMenuPress(view: CardHost): void {
	view.registerDomEvent(view.containerEl, 'pointerdown', (evt) => {
		if (!evt.isPrimary || !pressClosesMenu(view, evt)) return;
		view.swallowNextClick = true;
		evt.stopPropagation();
	}, { capture: true });
	view.registerDomEvent(view.containerEl, 'mousedown', (evt) => {
		if (!pressClosesMenu(view, evt)) return;
		// No native drag and no focus change; the event still reaches Obsidian, which closes the menu.
		evt.preventDefault();
		// A menu with no entries never shows, so it never hides: the press clears it either way.
		if (view.shownMenu) openMenusByDoc.get(view.contentEl.doc)?.delete(view.shownMenu);
		view.shownMenu = null;
	}, { capture: true });
}

function pressClosesMenu(view: CardHost, evt: MouseEvent): boolean {
	const target = evt.targetNode;
	const el = target?.instanceOf(Element) ? target : target?.parentElement ?? null;
	if (el?.closest('.princelists-selection-bar')) return false;
	return view.shownMenu !== null && evt.button === 0 && view.contentEl.contains(target);
}
