import { Menu, setIcon, setTooltip } from 'obsidian';
import { groupState } from '../core/group-edits';
import { barButtons, type BarButton } from '../core/group-menu';
import { MOVE_LIST_ICON } from '../constants';
import { contentStartLine } from '../obsidian/marker';
import { hasOtherLists, openMoveToList } from '../obsidian/move-to-list';
import { targetOf } from './dom';
import type { PrinceListView } from './list-view';
import { onMenuHide } from './menu-anchor';
import { showViewMenu } from './menu-press';
import { clearSelection, focusList } from './select';
import { addMoveChoices } from './move-menu';
import { addGroupEntries, deleteSelection, listHasHeadings, moveSelectionTo } from './selection-menu';
import { refreshSelectionDate } from './selection-date';
import type { SelectionHost } from './selection-host';
import { openSelectionTagPopover, syncSelectionTagModal } from './selection-tag-popover';
import { closeTagsPopover, isInTagsPopover, syncTagsPopover } from './tags-popover';

/** The class on the view's content while selecting. */
const SELECTING_CLASS = 'princelists-selecting';

// `shown`: the button whose menu shows, with that menu, or null. `closing`: the button a primary
// press found its own menu open on, so that press only closes the menu, which Obsidian does on
// mousedown.
interface SelectionBar {
	el: HTMLElement;
	buttons: Map<BarButton, HTMLButtonElement>;
	shown: { button: HTMLElement; menu: Menu } | null;
	closing: HTMLElement | null;
}

const bars = new WeakMap<SelectionHost, SelectionBar>();

const BUTTONS: readonly { button: BarButton; label: string; icon: string }[] = [
	{ button: 'move', label: 'Move to', icon: 'list-end' },
	{ button: 'date', label: 'Date', icon: 'calendar' },
	{ button: 'delete', label: 'Delete', icon: 'trash-2' },
	{ button: 'more', label: 'More', icon: 'more-horizontal' },
];

/**
 * Builds the bar for acting on the selection (selecting several rows, "The bar"): Done, then Move
 * to, Date and Delete, and More apart past a divider. It goes on `parentEl` (by default the view's
 * container where the floating "+" goes), hidden until syncSelectionBar shows it.
 */
export function buildSelectionBar(view: SelectionHost, parentEl: HTMLElement = view.containerEl): HTMLElement {
	const el = parentEl.createDiv({ cls: 'princelists-selection-bar', attr: { role: 'toolbar', 'aria-label': 'Selection' } });
	el.hide();
	const done = el.createEl('button', { cls: 'princelists-selection-done', attr: { 'aria-label': 'Done' } });
	setTooltip(done, 'Done');
	setIcon(done, 'x');
	el.createDiv({ cls: 'princelists-selection-divider', attr: { 'aria-hidden': 'true' } });
	const actionsEl = el.createDiv({ cls: 'princelists-selection-actions' });
	const actions = new Map<HTMLElement, () => void>([[done, () => clearSelection(view)]]);
	const buttons = new Map<BarButton, HTMLButtonElement>();
	for (const { button, label, icon } of BUTTONS) {
		if (button === 'more') actionsEl.createDiv({ cls: 'princelists-selection-divider', attr: { 'aria-hidden': 'true' } });
		const buttonEl = actionsEl.createEl('button', {
			cls: `princelists-selection-action princelists-selection-${button}`,
			attr: { 'aria-label': label, ...popupAttrs(button) },
		});
		setTooltip(buttonEl, label);
		setIcon(buttonEl.createSpan({ cls: 'princelists-selection-icon' }), icon);
		buttonEl.createSpan({ cls: 'princelists-selection-label', text: label });
		buttons.set(button, buttonEl);
		actions.set(buttonEl, () => act(view, button, buttonEl));
	}
	const bar: SelectionBar = { el, buttons, shown: null, closing: null };
	view.registerDomEvent(el, 'pointerdown', (evt) => {
		if (view.useModalPopovers) evt.stopPropagation();
		const buttonEl = targetOf(evt)?.closest('button') ?? null;
		bar.closing = evt.button === 0 && buttonEl !== null && buttonEl === bar.shown?.button ? buttonEl : null;
	});
	view.registerDomEvent(el, 'pointercancel', () => {
		bar.closing = null;
	});
	view.registerDomEvent(el, 'click', (evt) => {
		if (view.useModalPopovers) evt.stopPropagation();
		const buttonEl = targetOf(evt)?.closest('button');
		const closing = bar.closing;
		bar.closing = null;
		// A keyboard click has detail 0, so a press released off the bar can't swallow the next one.
		if (!buttonEl || buttonEl.disabled || (evt.detail !== 0 && buttonEl === closing)) return;
		// A click from the keyboard, which no mousedown came before to close the menu.
		if (buttonEl === bar.shown?.button) {
			bar.shown.menu.hide();
			return;
		}
		leaveTagPopover(view, buttonEl);
		actions.get(buttonEl)?.();
	});
	bars.set(view, bar);
	return el;
}

/** The bar while the view is selecting, which covers the list's bottom; null otherwise. */
export function shownSelectionBar(view: SelectionHost): HTMLElement | null {
	return view.selecting ? (bars.get(view)?.el ?? null) : null;
}

/**
 * Shows the bar while the view is selecting, named for how many rows are selected, with each button
 * enabled only while it has something to act on, and marks the view's content as selecting. Hides
 * both otherwise, first moving focus to the list if the bar holds it. Closes the tag popover once
 * the selection it opened for changes.
 */
export function syncSelectionBar(view: SelectionHost): void {
	view.contentEl.toggleClass(SELECTING_CLASS, view.selecting);
	const bar = bars.get(view);
	if (!bar) return;
	if (view.selecting) {
		const rows = view.selection.lines();
		bar.el.setAttr('aria-label', `${rows.length} selected`);
		const hasHeadings = listHasHeadings(view);
		const enabled = barButtons(groupState(view.text, contentStartLine(view.text), rows), hasHeadings, hasOtherLists(view.app, view.file?.path ?? null));
		for (const [button, buttonEl] of bar.buttons) buttonEl.disabled = !enabled[button];
		const moveBtn = bar.buttons.get('move');
		if (moveBtn) {
			if (hasHeadings) {
				moveBtn.setAttr('aria-haspopup', 'menu');
				moveBtn.setAttr('aria-expanded', bar.shown?.button === moveBtn ? 'true' : 'false');
			} else {
				moveBtn.setAttr('aria-haspopup', 'dialog');
				moveBtn.removeAttribute('aria-expanded');
			}
		}
	}
	if (view.useModalPopovers) syncSelectionTagModal(view);
	else syncTagsPopover(view as PrinceListView);
	refreshSelectionDate(view);
	if (!view.selecting && bar.el.contains(bar.el.doc.activeElement)) focusList(view);
	bar.el.toggle(view.selecting);
}

/**
 * Opens the selection's tag popover over the bar, for a menu's Tag…; nothing while the bar's More
 * button is missing or disabled.
 */
export function openSelectionTags(view: SelectionHost): void {
	const bar = bars.get(view);
	const button = bar?.buttons.get('more');
	if (bar && button && !button.disabled) openSelectionTagPopover(view, bar.el, button);
}

/**
 * Opens the menu of the list's headings over the bar's Move to button, for a menu's Move to heading…;
 * nothing while the button is missing or disabled.
 */
export function openMoveMenu(view: SelectionHost): void {
	const button = bars.get(view)?.buttons.get('move');
	if (button && !button.disabled && listHasHeadings(view)) showMoveMenu(view, button, false);
}

// Move to opens a menu of the list's headings (plus Move to list… if other lists exist), or opens
// Move to list… directly when the list has no headings. Date and More open their groups; Delete acts
// as the selection menu's entry does.
function act(view: SelectionHost, button: BarButton, buttonEl: HTMLElement): void {
	if (button === 'move') {
		if (listHasHeadings(view)) showMoveMenu(view, buttonEl, true);
		else openMoveToList(view, view.selection.lines(), { clearSelection: true });
	} else if (button === 'delete') deleteSelection(view);
	else showMenu(view, buttonEl, (menu) => addGroupEntries(view, menu, button));
}

function popupAttrs(button: BarButton): Record<string, string> {
	return button === 'delete' ? {} : { 'aria-haspopup': 'menu', 'aria-expanded': 'false' };
}

// Safari doesn't focus a clicked button, so the popover's field can keep focus while another button acts.
function leaveTagPopover(view: SelectionHost, buttonEl: HTMLElement): void {
	if (view.useModalPopovers) return;
	const listView = view as PrinceListView;
	if (isInTagsPopover(listView, buttonEl.doc.activeElement)) buttonEl.focus();
	closeTagsPopover(listView);
}

function showMoveMenu(view: SelectionHost, buttonEl: HTMLElement, includeMoveToList: boolean): void {
	showMenu(view, buttonEl, (menu) => {
		addMoveChoices(view, menu, (headingLine) => moveSelectionTo(view, headingLine));
		if (includeMoveToList && hasOtherLists(view.app, view.file?.path ?? null)) {
			menu.addSeparator();
			menu.addItem((item) =>
				item
					.setTitle('Move to list…')
					.setIcon(MOVE_LIST_ICON)
					.onClick(() => onMenuHide(menu, () => openMoveToList(view, view.selection.lines(), { clearSelection: true }))),
			);
		}
	});
}

// A press on the button while its menu shows closes the menu instead of opening it again.
function showMenu(view: SelectionHost, buttonEl: HTMLElement, fill: (menu: Menu) => void): void {
	const menu = new Menu();
	fill(menu);
	const bar = bars.get(view);
	if (bar) {
		bar.shown = { button: buttonEl, menu };
		buttonEl.setAttr('aria-expanded', 'true');
		onMenuHide(menu, () => {
			if (bar.shown?.menu === menu) bar.shown = null;
			if (bar.shown?.button !== buttonEl && buttonEl.getAttr('aria-haspopup') === 'menu') buttonEl.setAttr('aria-expanded', 'false');
		});
	}
	const { left, top, width } = buttonEl.getBoundingClientRect();
	showViewMenu(view, menu, () => menu.showAtPosition({ x: left, y: top, width, overlap: true }, buttonEl.doc));
}
