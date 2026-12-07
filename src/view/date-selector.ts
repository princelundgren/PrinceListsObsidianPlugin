import { getLanguage, Modal, Platform, setIcon, type App } from 'obsidian';
import { firstWeekday } from '../core/month-grid';
import { moveWhen, reminderOf, setReminder, setTime, timeOf } from '../core/reminder';
import { typedTime } from '../core/typed-time';
import { dayAfter, dayOf, whenOf } from '../core/when';
import { CARD_TOOLS_CLASS, placeCardPopover } from './card-tools';
import { WHEN_BUTTON_CLASS } from './card-when';
import { targetOf } from './dom';
import { queueLineEdit, queueRemoveWhen } from './line-edit';
import type { CardHost } from './card-host';
import { buildMonthGrid, focusMonthGrid, monthGridClick, monthGridKeyDown, showChosen, type MonthGrid } from './month-grid';
import { ADD_TIME_CLASS, buildTimeRow, REMOVE_TIME_CLASS, showTime } from './time-row';

const POPOVER_CLASS = 'princelists-date-popover';
export const SELECTOR_CLASS = 'princelists-date-selector';
const TODAY_CLASS = 'princelists-date-today';
const TOMORROW_CLASS = 'princelists-date-tomorrow';
const TIME_ROW_UNUSED_CLASS = 'princelists-time-row-unused';
const CLEAR_CLASS = 'princelists-date-clear';

/** The date selector's controls, which it shows or hides as the line reads. */
interface DateControls {
	today: HTMLElement;
	tomorrow: HTMLElement;
	grid: MonthGrid;
	timeRow: HTMLElement;
	addTime: HTMLElement;
	/** On desktop a text field, on a phone or tablet the platform's time input. */
	time: HTMLInputElement;
	removeTime: HTMLElement;
	clear: HTMLButtonElement;
}

/** The open date selector: its element, its controls, and on a phone the modal it's in rather than a popover. */
export interface DatePopover {
	el: HTMLElement;
	controls: DateControls;
	modal: Modal | null;
}

/**
 * Opens the date selector from the open card's When, and leaves it as it is when it's open. On a
 * phone or when `useModalPopovers` is set it opens in a modal instead, which the view's own state
 * and handlers treat as the popover. Only on desktop does the date selector focus the grid as it opens.
 */
export function openDateSelector(view: CardHost): void {
	if (view.datePopover) return;
	const tools = view.card?.el.querySelector<HTMLElement>(`.${CARD_TOOLS_CLASS}`);
	if (!tools || view.selected === null) return;
	if (Platform.isPhone || view.useModalPopovers) {
		openDateModal(view);
		return;
	}
	// Focusable itself, so a press on its gaps keeps focus inside it.
	const el = tools.createDiv({ cls: POPOVER_CLASS, attr: { role: 'dialog', 'aria-label': 'Date', tabindex: -1 } });
	const controls = buildSelector(view, el.createDiv({ cls: SELECTOR_CLASS }));
	view.datePopover = { el, controls, modal: null };
	refreshDateSelector(view);
	whenButtonOf(view)?.setAttr('aria-expanded', 'true');
	// Before it's placed it still hangs in the card, where focus would scroll the list to it.
	if (Platform.isDesktop) focusMonthGrid(controls.grid, { preventScroll: true });
	placeCardPopover(view, el);
}

// Its content is outside the view, so it takes its own clicks, changes and keys. On mobile nothing
// takes focus as it opens, so no keyboard rises.
function openDateModal(view: CardHost): void {
	const modal = new DateSelectorModal(
		view.app,
		(contentEl) => {
			const el = contentEl.createDiv({ cls: SELECTOR_CLASS });
			const controls = buildSelector(view, el);
			view.datePopover = { el, controls, modal };
			refreshDateSelector(view);
			el.addEventListener('change', (evt) => dateSelectorChange(view, evt));
			el.addEventListener('focusout', (evt) => {
				const target = targetOf(evt);
				if (target) dateSelectorFocusOut(view, target, null);
			});
			el.addEventListener('click', (evt) => {
				const target = targetOf(evt);
				if (target) dateSelectorClick(view, target);
			});
			el.addEventListener('keydown', (evt) => {
				// A text input's change comes only on blur, so Enter writes too.
				if (evt.target === controls.time && evt.key === 'Enter' && !evt.isComposing && controls.time.type !== 'time') {
					evt.preventDefault();
					writeDateSelectorTime(view);
				} else {
					monthGridKeyDown(controls.grid, evt);
				}
			});
			if (Platform.isDesktop) focusMonthGrid(controls.grid);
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

/** Closes the date selector, or its modal when opened as one. */
export function closeDateSelector(view: CardHost): void {
	const open = view.datePopover;
	if (!open) return;
	// Cleared first, so the modal's own close, which runs onClose, finds nothing left to do.
	view.datePopover = null;
	if (open.modal) open.modal.close();
	else open.el.remove();
	whenButtonOf(view)?.setAttr('aria-expanded', 'false');
}

/** Closes the date selector and focuses the card's When. */
export function escapeDateSelector(view: CardHost): void {
	closeDateSelector(view);
	whenButtonOf(view)?.focus();
}

/**
 * Closes the date selector for a press outside it, as Escape does, but first writes a time typed in
 * its field, as focus leaving the field would.
 */
export function pressOutsideDateSelector(view: CardHost): void {
	const time = view.datePopover?.controls.time;
	if (time && time.doc.activeElement === time) writeDateSelectorTime(view);
	escapeDateSelector(view);
}

/** Whether `target` is in the open date selector. */
export function isInDateSelector(view: CardHost, target: Node | null): boolean {
	return view.datePopover?.el.contains(target) ?? false;
}

/**
 * Handles focus leaving `target`, which was in the date selector. A time field left empty shows the
 * line's time again, since an empty one writes nothing. The popover closes once focus is outside it,
 * but not when the window loses focus, which leaves it as it leaves the repeat popover. The modal
 * closes on its own.
 */
export function dateSelectorFocusOut(view: CardHost, target: HTMLElement, focusing: HTMLElement | null): void {
	const open = view.datePopover;
	if (!open || !isInDateSelector(view, target) || !target.doc.hasFocus()) return;
	const { time } = open.controls;
	if (target === time && time.value === '') showLineTime(view, time);
	if (!open.modal && !isInDateSelector(view, focusing)) closeDateSelector(view);
}

/**
 * Handles a click on the card's When, or in the date selector on Today, Tomorrow, the grid, Add time,
 * Remove time or Clear. Returns whether `target` was on the When or in the selector.
 */
export function dateSelectorClick(view: CardHost, target: HTMLElement): boolean {
	if (target.closest(`.${WHEN_BUTTON_CLASS}`)) {
		if (view.datePopover) escapeDateSelector(view);
		else openDateSelector(view);
		return true;
	}
	const open = view.datePopover;
	if (!open || !isInDateSelector(view, target)) return false;
	const { controls } = open;
	if (monthGridClick(controls.grid, target)) return true;
	const defaultTime = view.overdueLook.style.defaultReminderTime;
	if (target.closest(`.${TODAY_CLASS}`)) writeLine(view, (text) => moveWhen(text, dayOf(new Date())));
	else if (target.closest(`.${TOMORROW_CLASS}`)) writeLine(view, (text) => moveWhen(text, dayAfter(new Date())));
	else if (target.closest(`.${ADD_TIME_CLASS}`)) writeLine(view, (text) => setTime(whenOf(text) === null ? moveWhen(text, dayOf(new Date())) : text, defaultTime), controls.time);
	else if (target.closest(`.${REMOVE_TIME_CLASS}`)) writeLine(view, (text) => setReminder(text, null), controls.addTime);
	else if (target.closest(`.${CLEAR_CLASS}`) && view.selected !== null) queueRemoveWhen(view, view.selected);
	return true;
}

/** Writes the date selector's time once its field changes (`writeDateSelectorTime`). */
export function dateSelectorChange(view: CardHost, evt: Event): void {
	if (isDateSelectorTime(view, evt.target)) writeDateSelectorTime(view);
}

/** Whether `target` is the open date selector's time field. */
export function isDateSelectorTime(view: CardHost, target: EventTarget | null): boolean {
	return target !== null && target === view.datePopover?.controls.time;
}

/**
 * Writes the time in the date selector's time field: the time the text field's text names, or the
 * time input's time. Text that names none puts the line's time back. An empty time input writes
 * nothing, since it is empty while a part of it is retyped.
 */
export function writeDateSelectorTime(view: CardHost): void {
	const field = view.datePopover?.controls.time;
	if (!field) return;
	const time = field.type === 'time' ? field.value || null : typedTime(field.value, getLanguage());
	if (time === null) {
		if (field.type !== 'time') showLineTime(view, field);
		return;
	}
	showTime(field, time);
	writeLine(view, (text) => setTime(text, time));
}

/**
 * Shows the open card's line in the date selector: its date in the grid; Add time while it has no
 * `⏰`, its time and × while it has a date, and an empty row for a `⏰` with no date; and Clear,
 * disabled while it has no date. The time field keeps what it shows while it has focus.
 */
export function refreshDateSelector(view: CardHost): void {
	const open = view.datePopover;
	const text = view.selected === null ? undefined : view.lines()[view.selected]?.text;
	if (!open || text === undefined) return;
	const { controls } = open;
	const when = whenOf(text);
	const written = reminderOf(text);
	const reminder = when === null ? null : written;
	showChosen(controls.grid, when);
	controls.timeRow.toggleClass(TIME_ROW_UNUSED_CLASS, written !== null && reminder === null);
	controls.addTime.toggle(written === null);
	controls.time.toggle(reminder !== null);
	controls.removeTime.toggle(reminder !== null);
	const typing = controls.time.doc.activeElement === controls.time;
	if (reminder !== null && !typing) showTime(controls.time, timeOf(reminder, view.overdueLook.style.defaultReminderTime));
	// Disabling what has focus blurs it, which would close the popover, so the grid takes focus first.
	if (when === null && controls.clear.doc.activeElement === controls.clear) focusMonthGrid(controls.grid);
	controls.clear.disabled = when === null;
}

// Each control takes a finger-sized box on a phone or tablet, the modal's included, which sits outside
// the view's content and its mobile class.
function buildSelector(view: CardHost, el: HTMLElement): DateControls {
	el.toggleClass('princelists-is-mobile', Platform.isMobile);
	const { today, tomorrow } = buildDayChoices(el);
	// refreshDateSelector then shows the line's date.
	const grid = buildMonthGrid(el, {
		chosen: null,
		today: dayOf(new Date()),
		language: getLanguage(),
		firstDay: firstWeekday(navigator.language),
		onChoose: (day) => writeLine(view, (text) => moveWhen(text, day)),
	});
	const { row: timeRow, addTime, time, removeTime } = buildTimeRow(el);
	const clear = el.createEl('button', { cls: CLEAR_CLASS, text: 'Clear' });
	return { today, tomorrow, grid, timeRow, addTime, time, removeTime, clear };
}

/** Adds the Today and Tomorrow row, each with its icon, that starts the date selector and the selection's Set date. */
export function buildDayChoices(parent: HTMLElement): { today: HTMLElement; tomorrow: HTMLElement } {
	const days = parent.createDiv({ cls: 'princelists-date-days' });
	return {
		today: iconButton(days, TODAY_CLASS, 'calendar-check', 'Today'),
		tomorrow: iconButton(days, TOMORROW_CLASS, 'calendar-plus', 'Tomorrow'),
	};
}

function iconButton(parent: HTMLElement, cls: string, icon: string, text: string): HTMLElement {
	const button = parent.createEl('button', { cls });
	setIcon(button.createSpan({ cls: 'princelists-date-selector-icon' }), icon);
	button.createSpan({ text });
	return button;
}

function showLineTime(view: CardHost, field: HTMLInputElement): void {
	const text = view.selected === null ? undefined : view.lines()[view.selected]?.text;
	const reminder = text === undefined ? null : reminderOf(text);
	if (reminder !== null) showTime(field, timeOf(reminder, view.overdueLook.style.defaultReminderTime));
}

// One write on the card's line, after which the selector shows the line as it reads (refreshCard), and
// `focusAfter` takes the focus the write's hiding a control took.
function writeLine(view: CardHost, change: (line: string) => string, focusAfter?: HTMLElement): void {
	const open = view.datePopover;
	if (!open || view.selected === null) return;
	queueLineEdit(view, view.selected, change, () => {
		if (focusAfter?.isShown() && focusLost(view, open)) focusAfter.focus();
	});
}

// Whether the popover is still open with focus on nothing, or on a control a write hid, rather than
// somewhere the user has gone. A modal keeps its focus, so no keyboard rises.
function focusLost(view: CardHost, open: DatePopover): boolean {
	const focused = open.el.doc.activeElement;
	const hidden = focused?.instanceOf(HTMLElement) === true && open.el.contains(focused) && !focused.isShown();
	const lost = focused === null || focused === open.el.doc.body || hidden;
	return view.datePopover === open && !open.modal && lost;
}

function whenButtonOf(view: CardHost): HTMLElement | null {
	return view.card?.el.querySelector<HTMLElement>(`.${WHEN_BUTTON_CLASS}`) ?? null;
}

/** The date selector on a phone, in Obsidian's own modal, as the repeat form is (`RepeatModal`). */
class DateSelectorModal extends Modal {
	constructor(
		app: App,
		private readonly fill: (contentEl: HTMLElement) => void,
		private readonly closed: () => void,
	) {
		super(app);
	}

	override onOpen(): void {
		if (!Platform.isPhone) this.modalEl.addClass('princelists-date-modal');
		this.fill(this.contentEl);
	}

	override onClose(): void {
		this.contentEl.empty();
		this.closed();
	}
}
