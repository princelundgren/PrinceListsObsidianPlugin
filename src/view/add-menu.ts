import { Platform, setIcon } from 'obsidian';
import { NEW_ITEM_ICON, RIBBON_ICON } from '../constants';
import { addMenuPlaces } from '../core/add-menu';
import { isInPlace, type PointerMark } from '../core/touch-drag';
import { isListText } from '../obsidian/marker';
import { newItem } from './add-button';
import { closeCard, isNewEmptyItem } from './card';
import { targetOf } from './dom';
import { ADD_KIND_ATTR, enableAddMenuDrag, type DraggableAddKind } from './drag-add-menu';
import type { RowDragHost } from './drag-host';
import { addHeading } from './heading-field';
import type { PrinceListView } from './list-view';
import { ROWS_DRAG } from './render-list';
import { openNewText, TEXT_ICON } from './text-editor';

/** Hold duration (ms) on the floating "+" button to open its speed-dial menu. */
export const ADD_HOLD_MS = 500;

const MENU_CLASS = 'princelists-add-menu';
const ITEM_CLASS = 'princelists-add-menu-item';
const ICON_CLASS = 'princelists-add-menu-icon';
const OPEN_CLASS = 'is-open';

interface MenuEntry {
	label: string;
	icon: string;
	dragKind?: DraggableAddKind;
	run: () => void;
}

/** The floating "+" button's speed-dial menu: New item, New text, New heading and New list. */
export interface AddMenu {
	el: HTMLElement;
	isOpen(): boolean;
	open(): void;
	close(restoreFocus?: boolean): void;
	swallowsClick(): boolean;
}

/**
 * Builds the floating speed-dial menu stacked above the "+" button, and wires right-click,
 * desktop mouse hold, keyboard navigation and outside-click dismissal. Touch hold is routed
 * through `drag-new-item.ts` so moving past the touch tolerance still starts a drag immediately.
 */
export function buildAddMenu(view: PrinceListView, button: HTMLButtonElement, edgeScroll: RowDragHost['edgeScroll']): AddMenu {
	const hasFocusGroup = 'focusGroup' in HTMLElement.prototype;
	const el = view.containerEl.createDiv({
		cls: MENU_CLASS,
		attr: {
			focusgroup: 'menu nomemory wrap',
			'aria-label': 'Add to list',
		},
	});
	el.toggleClass('princelists-is-mobile', Platform.isMobile);
	if (!hasFocusGroup) el.setAttribute('role', 'menu');
	el.hidden = true;

	button.setAttribute('aria-haspopup', 'menu');
	button.setAttribute('aria-expanded', 'false');

	let openState = false;
	let swallowClick = false;
	let holdPress: (PointerMark & { timer: number }) | null = null;
	const actions = new Map<HTMLElement, () => void>();

	const cancelHold = (): void => {
		if (!holdPress) return;
		window.clearTimeout(holdPress.timer);
		holdPress = null;
	};

	const menuItems = (): HTMLButtonElement[] =>
		Array.from(el.querySelectorAll<HTMLButtonElement>(`.${ITEM_CLASS}`)).filter((item) => !item.disabled);

	const focusEntry = (index: number): void => {
		const items = menuItems();
		const target = items[index];
		if (target) target.focus({ preventScroll: true });
	};

	const close = (restoreFocus = false): void => {
		swallowClick = false;
		if (!openState) return;
		openState = false;
		el.hidden = true;
		el.removeClass(OPEN_CLASS);
		button.removeClass(OPEN_CLASS);
		button.setAttribute('aria-expanded', 'false');
		if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
	};

	const currentPlaces = () => {
		const excludeLine = isNewEmptyItem(view) ? view.selected : null;
		const selected = excludeLine !== null ? null : view.selected;
		return addMenuPlaces(view.parse().model, selected, excludeLine);
	};

	const entries = (): MenuEntry[] => {
		const places = currentPlaces();
		const list: MenuEntry[] = [];
		if (view.onNewList) {
			const createList = view.onNewList;
			list.push({ label: 'New list', icon: RIBBON_ICON, run: createList });
		}
		list.push({
			label: 'New heading',
			icon: 'heading',
			dragKind: 'heading',
			run: () => {
				const { heading } = currentPlaces();
				closeCard(view);
				addHeading(view, heading);
			},
		});
		if (places.text) {
			list.push({
				label: 'New text',
				icon: TEXT_ICON,
				dragKind: 'text',
				run: () => {
					const { text } = currentPlaces();
					if (text) openNewText(view, text);
				},
			});
		}
		list.push({ label: 'New item', icon: NEW_ITEM_ICON, dragKind: 'item', run: () => newItem(view) });
		return list;
	};

	const swallowsDragClick = enableAddMenuDrag(view, el, edgeScroll, () => close(false));

	const open = (): void => {
		if (!isListText(view.text)) return;
		cancelHold();
		actions.clear();
		el.empty();
		for (const entry of entries()) {
			const item = el.createEl('button', { cls: ITEM_CLASS, attr: { type: 'button' } });
			if (!hasFocusGroup) item.setAttribute('role', 'menuitem');
			if (entry.dragKind) {
				item.setAttribute(ADD_KIND_ATTR, entry.dragKind);
				if (ROWS_DRAG) item.draggable = true;
			}
			setIcon(item.createSpan({ cls: ICON_CLASS, attr: { 'aria-hidden': 'true' } }), entry.icon);
			item.createSpan({ text: entry.label });
			actions.set(item, entry.run);
		}
		openState = true;
		el.hidden = false;
		el.addClass(OPEN_CLASS);
		button.addClass(OPEN_CLASS);
		button.setAttribute('aria-expanded', 'true');
	};

	view.registerDomEvent(el, 'click', (evt) => {
		if (swallowsDragClick()) return;
		const target = targetOf(evt)?.closest<HTMLElement>(`.${ITEM_CLASS}`) ?? null;
		const run = target ? actions.get(target) : undefined;
		if (!run) return;
		evt.stopPropagation();
		close(false);
		run();
	});

	// Desktop right-click toggles the speed dial; mobile contextmenu is suppressed in drag-new-item.ts.
	if (!Platform.isMobile) {
		view.registerDomEvent(button, 'contextmenu', (evt) => {
			evt.preventDefault();
			evt.stopPropagation();
			if (openState) close(false);
			else open();
		});
		// Desktop left-click hold opens the speed dial without blocking drag-to-place.
		view.registerDomEvent(button, 'pointerdown', (evt) => {
			cancelHold();
			swallowClick = false;
			if (openState || evt.pointerType !== 'mouse' || evt.button !== 0 || evt.ctrlKey || evt.metaKey || evt.shiftKey || evt.altKey) return;
			const timer = window.setTimeout(() => {
				holdPress = null;
				swallowClick = true;
				open();
			}, ADD_HOLD_MS);
			holdPress = { x: evt.clientX, y: evt.clientY, timer };
		});
		view.registerDomEvent(button, 'pointermove', (evt) => {
			if (holdPress && !isInPlace(holdPress, { x: evt.clientX, y: evt.clientY })) cancelHold();
		});
		view.registerDomEvent(button, 'dragstart', () => {
			cancelHold();
			close(false);
		});
		for (const ending of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
			view.registerDomEvent(button, ending, cancelHold);
		}
	}

	// Keyboard navigation from the trigger button and within the speed dial.
	view.registerDomEvent(button, 'keydown', (evt) => {
		if (evt.key === 'Escape' && openState) {
			evt.preventDefault();
			evt.stopPropagation();
			close(true);
		} else if ((evt.key === 'ArrowUp' || evt.key === 'ArrowDown') && openState) {
			evt.preventDefault();
			const items = menuItems();
			if (items.length > 0) focusEntry(evt.key === 'ArrowUp' ? items.length - 1 : 0);
		}
	});

	view.registerDomEvent(el, 'keydown', (evt) => {
		if (!openState) return;
		if (evt.key === 'Escape') {
			evt.preventDefault();
			evt.stopPropagation();
			close(true);
			return;
		}
		if (evt.key === 'Tab') {
			close(false);
			return;
		}
		const items = menuItems();
		if (items.length === 0) return;
		const current = items.indexOf(el.doc.activeElement as HTMLButtonElement);
		if (evt.key === 'Home') {
			evt.preventDefault();
			focusEntry(0);
		} else if (evt.key === 'End') {
			evt.preventDefault();
			focusEntry(items.length - 1);
		} else if (!hasFocusGroup && (evt.key === 'ArrowUp' || evt.key === 'ArrowDown')) {
			evt.preventDefault();
			const step = evt.key === 'ArrowUp' ? -1 : 1;
			const next = current < 0 ? (step < 0 ? items.length - 1 : 0) : (current + step + items.length) % items.length;
			focusEntry(next);
		}
	});

	// Window and document listeners follow the view into popout windows (window-return.ts).
	const listened = new Set<Window>();
	const listen = (win: Window) => {
		if (listened.has(win)) return;
		listened.add(win);
		if (!Platform.isMobile) {
			view.registerDomEvent(win, 'blur', () => {
				if (el.win === win) cancelHold();
			});
		}
		view.registerDomEvent(
			win.document,
			'pointerdown',
			(evt) => {
				if (!openState || el.win !== win) return;
				const target = evt.target as Node | null;
				if (target && (el.contains(target) || button.contains(target))) return;
				close(false);
				if (evt.isPrimary && target && view.contentEl.contains(target)) {
					view.swallowNextClick = true;
					evt.stopPropagation();
				}
			},
			{ capture: true },
		);
		view.registerDomEvent(
			win.document,
			'mousedown',
			(evt) => {
				if (!openState || el.win !== win || evt.button !== 0) return;
				const target = evt.target as Node | null;
				if (target && view.contentEl.contains(target) && !el.contains(target) && !button.contains(target)) {
					evt.preventDefault();
				}
			},
			{ capture: true },
		);
		view.registerDomEvent(win.document, 'focusin', (evt) => {
			if (!openState || el.win !== win) return;
			const target = evt.target as Node | null;
			if (target && (el.contains(target) || button.contains(target))) return;
			close(false);
		});
	};
	listen(el.win);
	view.register(el.onWindowMigrated(listen));

	view.register(() => {
		cancelHold();
		close(false);
	});

	return {
		el,
		isOpen: () => openState,
		open,
		close,
		swallowsClick: () => {
			const swallowed = swallowClick;
			swallowClick = false;
			return swallowed;
		},
	};
}
