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
import { clickSwallower } from './swallow-click';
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
 * mouse or pen hold, keyboard navigation and outside-click dismissal. Touch hold is routed
 * through `drag-new-item.ts` so moving past the touch tolerance still starts a drag immediately.
 */
export function buildAddMenu(view: PrinceListView, button: HTMLButtonElement, edgeScroll: RowDragHost['edgeScroll']): AddMenu {
	const el = view.containerEl.createDiv({
		cls: MENU_CLASS,
		attr: {
			role: 'menu',
			'aria-label': 'Add to list',
		},
	});
	el.toggleClass('princelists-is-mobile', Platform.isMobile);
	el.hidden = true;

	button.setAttribute('aria-haspopup', 'menu');
	button.setAttribute('aria-expanded', 'false');

	const swallow = clickSwallower();
	let openState = false;
	let holdPress: (PointerMark & { timer: number }) | null = null;
	const actions = new Map<HTMLElement, () => void>();

	const cancelHold = (): void => {
		if (!holdPress) return;
		window.clearTimeout(holdPress.timer);
		holdPress = null;
	};

	const releaseHold = (): void => {
		cancelHold();
		swallow.releaseSoon();
	};

	const menuItems = (): HTMLButtonElement[] =>
		Array.from(el.querySelectorAll<HTMLButtonElement>(`.${ITEM_CLASS}`)).filter((item) => !item.disabled);

	const focusEntry = (index: number): void => {
		const items = menuItems();
		const target = items[index];
		if (target) target.focus({ preventScroll: true });
	};

	const close = (restoreFocus = false): void => {
		cancelHold();
		if (!openState) return;
		openState = false;
		actions.clear();
		drag.cancel();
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

	const drag = enableAddMenuDrag(view, el, edgeScroll, () => close(false));

	const open = (): void => {
		if (!isListText(view.text) || view.selecting || button.hidden) return;
		cancelHold();
		actions.clear();
		el.empty();
		for (const entry of entries()) {
			const item = el.createEl('button', { cls: ITEM_CLASS, attr: { type: 'button', role: 'menuitem' } });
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
		if (!openState || drag.swallowsClick()) return;
		const target = targetOf(evt)?.closest<HTMLElement>(`.${ITEM_CLASS}`) ?? null;
		const run = target ? actions.get(target) : undefined;
		if (!run) return;
		evt.stopPropagation();
		close(false);
		run();
	});

	// Right-click (mouse/pen on any platform, including tablets with trackpads) toggles the speed dial;
	// touch long-press contextmenu is suppressed so only the hold timer opens it.
	let lastPointerType = '';
	view.registerDomEvent(button, 'contextmenu', (evt) => {
		evt.preventDefault();
		evt.stopPropagation();
		const pointerType = 'pointerType' in evt && evt.pointerType ? evt.pointerType : lastPointerType;
		if (pointerType === 'touch' && Platform.isMobile) return;
		if (openState) close(false);
		else open();
	});
	// Mouse or pen hold opens the speed dial on any platform without blocking drag-to-place.
	view.registerDomEvent(button, 'pointerdown', (evt) => {
		lastPointerType = evt.pointerType;
		cancelHold();
		swallow.reset();
		if (
			openState ||
			(evt.pointerType !== 'mouse' && evt.pointerType !== 'pen') ||
			evt.button !== 0 ||
			evt.ctrlKey ||
			evt.metaKey ||
			evt.shiftKey ||
			evt.altKey
		) {
			return;
		}
		const timer = window.setTimeout(() => {
			holdPress = null;
			swallow.set();
			open();
		}, ADD_HOLD_MS);
		holdPress = { x: evt.clientX, y: evt.clientY, timer };
	});
	view.registerDomEvent(button, 'pointermove', (evt) => {
		if (holdPress && !isInPlace(holdPress, { x: evt.clientX, y: evt.clientY })) cancelHold();
	});
	view.registerDomEvent(button, 'dragstart', () => {
		cancelHold();
		swallow.reset();
		close(false);
	});
	for (const ending of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
		view.registerDomEvent(button, ending, releaseHold);
	}

	const isUnmodified = (evt: KeyboardEvent): boolean => !evt.altKey && !evt.ctrlKey && !evt.metaKey && !evt.shiftKey;

	// Keyboard users can open the speed dial from a focused "+" with ArrowUp or ArrowDown.
	view.registerDomEvent(button, 'keydown', (evt) => {
		lastPointerType = '';
		if (openState || !isUnmodified(evt) || (evt.key !== 'ArrowUp' && evt.key !== 'ArrowDown')) return;
		evt.preventDefault();
		evt.stopPropagation();
		open();
		const items = menuItems();
		if (items.length > 0) focusEntry(evt.key === 'ArrowUp' ? items.length - 1 : 0);
	});

	view.registerDomEvent(el, 'keydown', (evt) => {
		if (!openState || !isUnmodified(evt)) return;
		const items = menuItems();
		if (items.length === 0) return;
		const current = items.indexOf(el.doc.activeElement as HTMLButtonElement);
		if (evt.key === 'Home') {
			evt.preventDefault();
			evt.stopPropagation();
			focusEntry(0);
		} else if (evt.key === 'End') {
			evt.preventDefault();
			evt.stopPropagation();
			focusEntry(items.length - 1);
		} else if (evt.key === 'ArrowUp' || evt.key === 'ArrowDown') {
			evt.preventDefault();
			evt.stopPropagation();
			const step = evt.key === 'ArrowUp' ? -1 : 1;
			const next = current < 0 ? (step < 0 ? items.length - 1 : 0) : (current + step + items.length) % items.length;
			focusEntry(next);
		}
	});

	// Window and document listeners follow the view into popout windows (window-return.ts).
	const listened = new Set<Window>();
	let suppressMouseDown = false;
	const listen = (win: Window) => {
		if (listened.has(win)) return;
		listened.add(win);
		view.registerDomEvent(win, 'blur', () => {
			if (el.win === win) releaseHold();
		});
		view.registerDomEvent(
			win.document,
			'keydown',
			(evt) => {
				if (!openState || el.win !== win || evt.isComposing) return;
				if (evt.key === 'Escape') {
					evt.preventDefault();
					evt.stopPropagation();
					close(true);
				} else if (evt.key === 'Tab') {
					close(el.contains(el.doc.activeElement));
				} else if (
					isUnmodified(evt) &&
					(evt.key === 'ArrowUp' || evt.key === 'ArrowDown' || evt.key === 'Home' || evt.key === 'End') &&
					!el.contains(el.doc.activeElement)
				) {
					evt.preventDefault();
					evt.stopPropagation();
					const items = menuItems();
					if (items.length > 0) focusEntry(evt.key === 'ArrowUp' || evt.key === 'End' ? items.length - 1 : 0);
				}
			},
			{ capture: true },
		);
		view.registerDomEvent(
			win.document,
			'pointerdown',
			(evt) => {
				suppressMouseDown = false;
				if (!openState || el.win !== win) return;
				const target = evt.target as Node | null;
				if (target && (el.contains(target) || button.contains(target))) return;
				close(false);
				if (evt.isPrimary && evt.button === 0 && target && view.contentEl.contains(target)) {
					suppressMouseDown = true;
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
				if (!suppressMouseDown) return;
				suppressMouseDown = false;
				if (el.win === win && evt.button === 0) evt.preventDefault();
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
		swallow.reset();
		close(false);
	});

	return {
		el,
		isOpen: () => openState,
		open,
		close,
		swallowsClick: () => swallow.take(),
	};
}
