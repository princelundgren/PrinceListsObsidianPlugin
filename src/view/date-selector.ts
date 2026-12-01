import { ButtonComponent, Modal, Platform, setIcon, type App } from 'obsidian';
import { moveWhen, reminderOf, setReminder, setTime, timeFromInput, timeOf } from '../core/reminder';
import { whenOf } from '../core/when';
import { CARD_TOOLS_CLASS, placeCardPopover } from './card-tools';
import { WHEN_BUTTON_CLASS, WHEN_INPUT_CLASS } from './card-when';
import { labelBy, targetOf } from './dom';
import { queueLineEdit, queueRemoveWhen } from './line-edit';
import type { PrinceListView } from './list-view';

const POPOVER_CLASS = 'princelists-date-popover';
const SELECTOR_CLASS = 'princelists-date-selector';
const ADD_TIME_CLASS = 'princelists-add-time';
const TIME_ROW_CLASS = 'princelists-time-row';
const TIME_INPUT_CLASS = 'princelists-time-input';
const REMOVE_TIME_CLASS = 'princelists-remove-time';
const REMOVE_DATE_CLASS = 'princelists-remove-date';

/** The date selector's controls, which it shows or hides as the line reads. */
interface DateControls {
	day: HTMLInputElement;
	addTime: HTMLElement;
	timeRow: HTMLElement;
	time: HTMLInputElement;
	removeDate: HTMLElement;
}

/** The open date selector: its element, its controls, and on mobile the modal it's in rather than a popover. */
export interface DatePopover {
	el: HTMLElement;
	controls: DateControls;
	modal: Modal | null;
}

/**
 * Opens the date selector from the open card's When, and leaves it as it is when it's open. On
 * mobile it opens in a modal instead, which the view's own state and handlers treat as the popover.
 */
export function openDateSelector(view: PrinceListView): void {
	if (view.datePopover) return;
	const tools = view.card?.el.querySelector<HTMLElement>(`.${CARD_TOOLS_CLASS}`);
	if (!tools || view.selected === null) return;
	if (Platform.isMobile) {
		openDateModal(view);
		return;
	}
	// Focusable itself, so a press on its gaps keeps focus inside it.
	const el = tools.createDiv({ cls: POPOVER_CLASS, attr: { role: 'dialog', tabindex: -1 } });
	labelBy(el, el.createDiv({ cls: 'princelists-date-title', text: 'Date' }));
	const controls = buildSelector(el.createDiv({ cls: SELECTOR_CLASS }));
	view.datePopover = { el, controls, modal: null };
	refreshDateSelector(view);
	whenButtonOf(view)?.setAttr('aria-expanded', 'true');
	// Before it's placed it still hangs in the card, where focus would scroll the list to it.
	controls.day.focus({ preventScroll: true });
	placeCardPopover(view, el);
}

// Its content is outside the view, so it takes its own clicks and changes. No field takes focus as it
// opens, which would raise the keyboard.
function openDateModal(view: PrinceListView): void {
	const modal = new DateSelectorModal(
		view.app,
		(contentEl) => {
			const el = contentEl.createDiv({ cls: SELECTOR_CLASS });
			view.datePopover = { el, controls: buildSelector(el), modal };
			refreshDateSelector(view);
			el.addEventListener('change', (evt) => dateSelectorChange(view, evt));
			el.addEventListener('focusout', (evt) => {
				const target = targetOf(evt);
				const focusing = evt.relatedTarget as Node | null;
				if (target) dateSelectorFocusOut(view, target, focusing?.instanceOf(HTMLElement) ? focusing : null);
			});
			el.addEventListener('click', (evt) => {
				const target = targetOf(evt);
				if (target) dateSelectorClick(view, target);
			});
		},
		() => {
			if (view.datePopover?.modal !== modal) return;
			view.datePopover = null;
			whenButtonOf(view)?.setAttr('aria-expanded', 'false');
		},
	);
	modal.open();
	whenButtonOf(view)?.setAttr('aria-expanded', 'true');
}

/** Closes the date selector, or on mobile its modal. */
export function closeDateSelector(view: PrinceListView): void {
	const open = view.datePopover;
	if (!open) return;
	// Cleared first, so the modal's own close, which runs onClose, finds nothing left to do.
	view.datePopover = null;
	if (open.modal) open.modal.close();
	else open.el.remove();
	whenButtonOf(view)?.setAttr('aria-expanded', 'false');
}

/** Closes the date selector and focuses the card's When. */
export function escapeDateSelector(view: PrinceListView): void {
	closeDateSelector(view);
	whenButtonOf(view)?.focus();
}

/** Whether `target` is in the open date selector. */
export function isInDateSelector(view: PrinceListView, target: Node | null): boolean {
	return view.datePopover?.el.contains(target) ?? false;
}

/**
 * Handles focus leaving `target`, which was in the date selector. A time input left cleared shows
 * the line's time again, since a cleared input writes nothing. The popover closes once focus is
 * outside it, but not when the window loses focus, which leaves it as it leaves the repeat popover.
 * The date input keeps focus while the browser's picker shows, so its picker doesn't close it. The
 * mobile modal closes on its own.
 */
export function dateSelectorFocusOut(view: PrinceListView, target: HTMLElement, focusing: HTMLElement | null): void {
	const open = view.datePopover;
	if (!open || !isInDateSelector(view, target) || !target.doc.hasFocus()) return;
	if (target === open.controls.time) showLineTime(view, open.controls.time);
	if (!open.modal && !isInDateSelector(view, focusing)) closeDateSelector(view);
}

/** The open date selector's date input, whose picker may show over it. */
export function dateSelectorInput(view: PrinceListView): HTMLInputElement | null {
	return view.datePopover?.controls.day ?? null;
}

/** Handles a click on the card's When, Add time, Remove time or Remove date. Returns whether `target` was on one. */
export function dateSelectorClick(view: PrinceListView, target: HTMLElement): boolean {
	if (target.closest(`.${WHEN_BUTTON_CLASS}`)) {
		if (view.datePopover) escapeDateSelector(view);
		else openDateSelector(view);
		return true;
	}
	const open = view.datePopover;
	if (!open || !isInDateSelector(view, target)) return false;
	const { controls } = open;
	const defaultTime = view.overdueLook.style.defaultReminderTime;
	if (target.closest(`.${ADD_TIME_CLASS}`)) writeLine(view, (text) => setTime(text, defaultTime), controls.time);
	else if (target.closest(`.${REMOVE_TIME_CLASS}`)) writeLine(view, (text) => setReminder(text, null), controls.addTime);
	else if (target.closest(`.${REMOVE_DATE_CLASS}`)) removeDate(view, open);
	return true;
}

/** Writes a change to the date selector's date or time input. */
export function dateSelectorChange(view: PrinceListView, evt: Event): void {
	const open = view.datePopover;
	if (!open) return;
	const { day, time } = open.controls;
	if (evt.target === day) {
		const chosen = day.value;
		if (chosen === '') removeDate(view, open);
		else writeLine(view, (text) => moveWhen(text, chosen));
	} else if (evt.target === time) {
		const chosen = timeFromInput(time.value);
		if (chosen !== null) writeLine(view, (text) => setTime(text, chosen));
	}
}

/** Shows the open card's line in the date selector: its date, and Add time or its time. An input with focus keeps what it shows. */
export function refreshDateSelector(view: PrinceListView): void {
	const open = view.datePopover;
	const text = view.selected === null ? undefined : view.lines()[view.selected]?.text;
	if (!open || text === undefined) return;
	const { controls } = open;
	const when = whenOf(text);
	const reminder = reminderOf(text);
	showValue(controls.day, when ?? '');
	controls.addTime.toggle(when !== null && reminder === null);
	controls.timeRow.toggle(reminder !== null);
	if (reminder !== null) showValue(controls.time, timeOf(reminder, view.overdueLook.style.defaultReminderTime));
	controls.removeDate.toggle(when !== null);
}

// What the input shows even with focus, which focus leaving it has just ended.
function showLineTime(view: PrinceListView, input: HTMLInputElement): void {
	const text = view.selected === null ? undefined : view.lines()[view.selected]?.text;
	const reminder = text === undefined ? null : reminderOf(text);
	if (reminder !== null) input.value = timeOf(reminder, view.overdueLook.style.defaultReminderTime);
}

function buildSelector(el: HTMLElement): DateControls {
	const day = el.createEl('input', { cls: WHEN_INPUT_CLASS, type: 'date', attr: { 'aria-label': 'Date' } });
	const addTime = el.createEl('button', { cls: ADD_TIME_CLASS });
	setIcon(addTime.createSpan({ cls: 'princelists-date-selector-icon' }), 'bell');
	addTime.createSpan({ text: 'Add time' });
	const timeRow = el.createDiv({ cls: TIME_ROW_CLASS });
	setIcon(timeRow.createSpan({ cls: 'princelists-date-selector-icon', attr: { 'aria-hidden': 'true' } }), 'bell');
	const time = timeRow.createEl('input', { cls: TIME_INPUT_CLASS, type: 'time', attr: { 'aria-label': 'Time' } });
	setIcon(timeRow.createEl('button', { cls: REMOVE_TIME_CLASS, attr: { 'aria-label': 'Remove time' } }), 'x');
	const removeDate = new ButtonComponent(el).setButtonText('Remove date').buttonEl;
	removeDate.addClass(REMOVE_DATE_CLASS);
	return { day, addTime, timeRow, time, removeDate };
}

function showValue(input: HTMLInputElement, value: string): void {
	if (input.doc.activeElement !== input) input.value = value;
}

// One write on the card's line, after which the selector shows the line as it reads (refreshCard), and
// `focusAfter` takes the focus the write's hiding a control took.
function writeLine(view: PrinceListView, change: (line: string) => string, focusAfter?: HTMLElement): void {
	const open = view.datePopover;
	if (!open || view.selected === null) return;
	queueLineEdit(view, view.selected, change, () => {
		if (focusAfter) keepFocus(view, open, focusAfter);
	});
}

// Removes the date and the time with it, and the date input takes the focus Remove date had.
function removeDate(view: PrinceListView, open: DatePopover): void {
	if (view.selected === null) return;
	queueRemoveWhen(view, view.selected, () => keepFocus(view, open, open.controls.day));
}

// Unless the user has gone elsewhere. A modal keeps its focus, so no keyboard rises.
function keepFocus(view: PrinceListView, open: DatePopover, next: HTMLElement): void {
	const focused = open.el.doc.activeElement;
	const hidden = focused?.instanceOf(HTMLElement) === true && open.el.contains(focused) && !focused.isShown();
	const lost = focused === null || focused === open.el.doc.body || hidden;
	if (view.datePopover === open && !open.modal && lost && next.isShown()) next.focus();
}

function whenButtonOf(view: PrinceListView): HTMLElement | null {
	return view.card?.el.querySelector<HTMLElement>(`.${WHEN_BUTTON_CLASS}`) ?? null;
}

/** The date selector on mobile, in Obsidian's own modal, as the repeat form is (`RepeatModal`). */
class DateSelectorModal extends Modal {
	constructor(
		app: App,
		private readonly fill: (contentEl: HTMLElement) => void,
		private readonly closed: () => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Date');
		this.fill(this.contentEl);
	}

	override onClose(): void {
		this.contentEl.empty();
		this.closed();
	}
}
