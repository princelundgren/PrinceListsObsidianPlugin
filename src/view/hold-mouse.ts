import { Platform } from 'obsidian';
import { HOLD_MS, isInPlace, type PointerMark } from '../core/touch-drag';
import { CARD_CLASS, isNewEmptyItem } from './card';
import { COLLAPSE_CLASS } from './collapse';
import { targetOf } from './dom';
import { ownClosest } from './own-rows';
import { DRAGGING_CLASS, HEADING_CLASS, ITEM_CLASS, lineOf, TICK_SELECTOR } from './render-list';
import { PRESSED_CLASS } from './row-classes';
import { closeCardForSelection, drawSelection, focusList, selectOnHold } from './select';
import type { SelectionHost } from './selection-host';
import { onElementWindow } from './window-return';

// What a hold doesn't count on: the checkbox and the zone beside it, the collapse arrow, a link and a field.
const NOT_A_HOLD_ZONE = `${TICK_SELECTOR}, .${COLLAPSE_CLASS}, a, textarea, input`;

interface MousePress extends PointerMark {
	row: HTMLElement;
	holdTimer: number;
}

/**
 * Selecting with a mouse by holding a row or a heading (spec, "Starting to select"): a press of the
 * main button, with no modifier, shows the row as pressed while no card is open and, if held in
 * place as long as a touch hold, selects the row as a touch hold does, with the open card's item.
 * The card closes at the release, or as a drag starts. Moving past the tolerance first, or starting
 * a drag, forgets the press. The click that follows the release is swallowed.
 */
export function enableMouseHold(view: SelectionHost): void {
	const rowsEl = view.selectionRowsEl;
	let press: MousePress | null = null;
	// A hold selected the open card's item, and the card closes once the button is up.
	let cardToClose = false;
	const closeHeldCard = (): void => {
		if (!cardToClose) return;
		cardToClose = false;
		if (closeCardForSelection(view) === null) return;
		focusList(view);
		drawSelection(view);
	};
	const forgetPress = (): void => {
		if (!press) return;
		window.clearTimeout(press.holdTimer);
		press.row.removeClass(PRESSED_CLASS);
		press = null;
	};
	view.register(forgetPress);
	view.registerDomEvent(rowsEl, 'pointerdown', (evt) => {
		forgetPress();
		cardToClose = false;
		const allowed = evt.pointerType === 'mouse' || (Platform.isDesktop && evt.pointerType === 'pen');
		if (!allowed || !evt.isPrimary || evt.button !== 0 || evt.ctrlKey || evt.metaKey || evt.shiftKey || evt.altKey) return;
		const target = targetOf(evt);
		if (!target || target.closest(NOT_A_HOLD_ZONE)) return;
		const row = ownClosest(rowsEl, target, `.${ITEM_CLASS}, .${HEADING_CLASS}`);
		if (!row || row.hasClass(CARD_CLASS) || view.card?.el.contains(target)) return;
		if (!view.card) row.addClass(PRESSED_CLASS);
		const holdTimer = window.setTimeout(() => {
			row.removeClass(PRESSED_CLASS);
			press = null;
			cardToClose = holdRow(view, row);
		}, HOLD_MS);
		press = { row, x: evt.clientX, y: evt.clientY, holdTimer };
	});
	view.registerDomEvent(rowsEl, 'pointermove', (evt) => {
		if (rowsEl.hasClass(DRAGGING_CLASS)) {
			forgetPress();
			cardToClose = false;
			return;
		}
		if (press && !isInPlace(press, { x: evt.clientX, y: evt.clientY })) forgetPress();
	});
	// On the window, since the button can come up outside the list once the press is forgotten,
	// and switching away mid-hold loses the pointerup, so the blur ends the press.
	onElementWindow(view, rowsEl, (win) => {
		const endPress = (): void => {
			if (rowsEl.win !== win) return;
			forgetPress();
			if (rowsEl.hasClass(DRAGGING_CLASS)) {
				cardToClose = false;
				return;
			}
			closeHeldCard();
		};
		view.registerDomEvent(win, 'pointerup', endPress);
		view.registerDomEvent(win, 'blur', endPress);
	});
	view.registerDomEvent(rowsEl, 'pointercancel', forgetPress);
	view.registerDomEvent(rowsEl, 'pointerleave', forgetPress);
}

// Selects the held row with the open card's item, unless that item is new and empty, which closing the
// card removes. Returns whether a card is open. The card stays open while the button is down, since
// closing it can move the row from under the press, and Chromium cancels a drag that starts from a row
// that moved (step one, "Dragging").
function holdRow(view: SelectionHost, row: HTMLElement): boolean {
	const line = lineOf(row);
	if (line === null || !row.isConnected) return false;
	view.swallowNextClick = true;
	selectOnHold(view, line, view.card && !isNewEmptyItem(view) ? view.selected : null);
	return view.card !== null;
}
