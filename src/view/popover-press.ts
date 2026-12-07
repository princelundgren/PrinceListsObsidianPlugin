import { escapeRepeatPopover, isInRepeatPopover } from './card-repeat';
import { escapeTagField } from './card-tags';
import { isInDateSelector, pressOutsideDateSelector } from './date-selector';
import type { CardHost } from './card-host';

/**
 * A primary press in the list outside the open card's tag field, repeat popover or date selector only
 * closes it, as a press while one of the view's menus shows only closes the menu (spec, "Selecting and
 * adding"): it opens, ticks, selects and drags nothing, its click is held back, and the card stays
 * open. Focus goes back to the button that opened it. Both run in the capture phase, before the view's
 * own listeners.
 */
export function registerPopoverPress(view: CardHost): void {
	let pressClosedIt = false;
	view.registerDomEvent(view.containerEl, 'pointerdown', (evt) => {
		pressClosedIt = evt.isPrimary && evt.button === 0 && closePopoverAt(view, evt.targetNode);
		if (!pressClosedIt) return;
		view.swallowNextClick = true;
		evt.stopPropagation();
	}, { capture: true });
	view.registerDomEvent(view.containerEl, 'mousedown', (evt) => {
		// No native drag and no focus change: the focus the close gave, or had, stays.
		if (pressClosedIt) evt.preventDefault();
		pressClosedIt = false;
	}, { capture: true });
}

// Closes what a press on `target` closes, and returns whether it closed anything.
function closePopoverAt(view: CardHost, target: Node | null): boolean {
	// A press while a menu shows over the field or popover closes only the menu.
	if (view.shownMenu !== null || !view.contentEl.contains(target)) return false;
	const el = target?.instanceOf(Element) ? target : target?.parentElement ?? null;
	if (el?.closest('.princelists-selection-bar')) return false;
	if (view.tagField) {
		if (view.tagField.el.contains(target)) return false;
		escapeTagField(view);
		return true;
	}
	if (view.repeatPopover) {
		if (isInRepeatPopover(view, target)) return false;
		escapeRepeatPopover(view);
		return true;
	}
	if (!view.datePopover || isInDateSelector(view, target)) return false;
	pressOutsideDateSelector(view);
	return true;
}
