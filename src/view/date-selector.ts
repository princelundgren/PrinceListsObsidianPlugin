import { DropdownComponent, getLanguage, Modal, Platform, setIcon, type App } from 'obsidian';
import { firstWeekday, timeChoices } from '../core/month-grid';
import { formatTime, moveWhen, reminderOf, setReminder, setTime, timeOf } from '../core/reminder';
import { dayAfter, dayOf, whenOf } from '../core/when';
import { CARD_TOOLS_CLASS, placeCardPopover } from './card-tools';
import { WHEN_BUTTON_CLASS } from './card-when';
import { labelBy, targetOf } from './dom';
import { queueLineEdit, queueRemoveWhen } from './line-edit';
import type { PrinceListView } from './list-view';
import { buildMonthGrid, focusMonthGrid, monthGridClick, monthGridKeyDown, showChosen, type MonthGrid } from './month-grid';

const POPOVER_CLASS = 'princelists-date-popover';
const SELECTOR_CLASS = 'princelists-date-selector';
const TODAY_CLASS = 'princelists-date-today';
const TOMORROW_CLASS = 'princelists-date-tomorrow';
const ADD_TIME_CLASS = 'princelists-add-time';
const TIME_ROW_CLASS = 'princelists-time-row';
const TIME_ROW_UNUSED_CLASS = 'princelists-time-row-unused';
const TIME_LIST_CLASS = 'princelists-time-list';
const REMOVE_TIME_CLASS = 'princelists-remove-time';
const REMOVE_DATE_CLASS = 'princelists-remove-date';

/** The date selector's controls, which it shows or hides as the line reads. */
interface DateControls {
	today: HTMLElement;
	tomorrow: HTMLElement;
	grid: MonthGrid;
	timeRow: HTMLElement;
	addTime: HTMLElement;
	time: DropdownComponent;
	removeTime: HTMLElement;
	removeDate: HTMLButtonElement;
}

/** The open date selector: its element, its controls, and on a phone the modal it's in rather than a popover. */
export interface DatePopover {
	el: HTMLElement;
	controls: DateControls;
	modal: Modal | null;
}

/**
 * Opens the date selector from the open card's When, and leaves it as it is when it's open. On a
 * phone it opens in a modal instead, which the view's own state and handlers treat as the popover.
 * Only on desktop does the grid take focus as it opens.
 */
export function openDateSelector(view: PrinceListView): void {
	if (view.datePopover) return;
	const tools = view.card?.el.querySelector<HTMLElement>(`.${CARD_TOOLS_CLASS}`);
	if (!tools || view.selected === null) return;
	if (Platform.isPhone) {
		openDateModal(view);
		return;
	}
	// Focusable itself, so a press on its gaps keeps focus inside it.
	const el = tools.createDiv({ cls: POPOVER_CLASS, attr: { role: 'dialog', tabindex: -1 } });
	labelBy(el, el.createDiv({ cls: 'princelists-date-title', text: 'Date' }));
	const controls = buildSelector(view, el.createDiv({ cls: SELECTOR_CLASS }));
	view.datePopover = { el, controls, modal: null };
	refreshDateSelector(view);
	whenButtonOf(view)?.setAttr('aria-expanded', 'true');
	// Before it's placed it still hangs in the card, where focus would scroll the list to it.
	if (Platform.isDesktop) focusMonthGrid(controls.grid, { preventScroll: true });
	placeCardPopover(view, el);
}

// Its content is outside the view, so it takes its own clicks, changes and keys. Nothing takes focus
// as it opens, so no keyboard rises.
function openDateModal(view: PrinceListView): void {
	const modal = new DateSelectorModal(
		view.app,
		(contentEl) => {
			const el = contentEl.createDiv({ cls: SELECTOR_CLASS });
			const controls = buildSelector(view, el);
			view.datePopover = { el, controls, modal };
			refreshDateSelector(view);
			el.addEventListener('change', (evt) => dateSelectorChange(view, evt));
			el.addEventListener('click', (evt) => {
				const target = targetOf(evt);
				if (target) dateSelectorClick(view, target);
			});
			el.addEventListener('keydown', (evt) => monthGridKeyDown(controls.grid, evt));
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

/** Closes the date selector, or on a phone its modal. */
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
 * Handles focus leaving `target`, which was in the date selector. The popover closes once focus is
 * outside it, but not when the window loses focus, which leaves it as it leaves the repeat popover.
 * The time list keeps focus while its list shows, so its list doesn't close it. The modal closes on
 * its own.
 */
export function dateSelectorFocusOut(view: PrinceListView, target: HTMLElement, focusing: HTMLElement | null): void {
	const open = view.datePopover;
	if (!open || open.modal || !isInDateSelector(view, target) || !target.doc.hasFocus()) return;
	if (!isInDateSelector(view, focusing)) closeDateSelector(view);
}

/** The open date selector's time list, whose list of times may show over it. */
export function dateSelectorTimeList(view: PrinceListView): HTMLSelectElement | null {
	return view.datePopover?.controls.time.selectEl ?? null;
}

/**
 * Handles a click on the card's When, or in the date selector on Today, Tomorrow, the grid, Add time,
 * Remove time or Remove date. Returns whether `target` was on the When or in the selector.
 */
export function dateSelectorClick(view: PrinceListView, target: HTMLElement): boolean {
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
	else if (target.closest(`.${ADD_TIME_CLASS}`)) writeLine(view, (text) => setTime(whenOf(text) === null ? moveWhen(text, dayOf(new Date())) : text, defaultTime), controls.time.selectEl);
	else if (target.closest(`.${REMOVE_TIME_CLASS}`)) writeLine(view, (text) => setReminder(text, null), controls.addTime);
	else if (target.closest(`.${REMOVE_DATE_CLASS}`) && view.selected !== null) queueRemoveWhen(view, view.selected);
	return true;
}

/** Writes a time chosen from the date selector's time list. */
export function dateSelectorChange(view: PrinceListView, evt: Event): void {
	const timeList = dateSelectorTimeList(view);
	if (!timeList || evt.target !== timeList) return;
	const chosen = timeList.value;
	writeLine(view, (text) => setTime(text, chosen));
}

/**
 * Shows the open card's line in the date selector: its date in the grid; Add time while it has no
 * `⏰`, its time and × while it has a date, and an empty row for a `⏰` with no date; and Remove date,
 * disabled while it has no date. The time list keeps what it shows while it has focus.
 */
export function refreshDateSelector(view: PrinceListView): void {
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
	controls.time.selectEl.toggle(reminder !== null);
	controls.removeTime.toggle(reminder !== null);
	if (reminder !== null) showTime(controls.time, timeOf(reminder, view.overdueLook.style.defaultReminderTime));
	// Disabling what has focus blurs it, which would close the popover, so the grid takes focus first.
	if (when === null && controls.removeDate.doc.activeElement === controls.removeDate) focusMonthGrid(controls.grid);
	controls.removeDate.disabled = when === null;
}

// Each control takes a finger-sized box on a phone or tablet, the modal's included, which sits outside
// the view's content and its mobile class.
function buildSelector(view: PrinceListView, el: HTMLElement): DateControls {
	el.toggleClass('princelists-is-mobile', Platform.isMobile);
	const days = el.createDiv({ cls: 'princelists-date-days' });
	const today = iconButton(days, TODAY_CLASS, 'calendar-check', 'Today');
	const tomorrow = iconButton(days, TOMORROW_CLASS, 'calendar-plus', 'Tomorrow');
	// refreshDateSelector then shows the line's date.
	const grid = buildMonthGrid(el, {
		chosen: null,
		today: dayOf(new Date()),
		language: getLanguage(),
		firstDay: firstWeekday(navigator.language),
		onChoose: (day) => writeLine(view, (text) => moveWhen(text, day)),
	});
	// One box holds Add time, or the time list and ×, so adding or removing a time resizes nothing.
	const timeRow = el.createDiv({ cls: TIME_ROW_CLASS });
	const timeLabel = timeRow.createSpan({ cls: 'princelists-time-label', text: 'Time' });
	const timeBox = timeRow.createDiv({ cls: 'princelists-time-box' });
	const addTime = timeBox.createEl('button', { cls: ADD_TIME_CLASS, text: 'Add time' });
	const time = new DropdownComponent(timeBox);
	time.selectEl.addClass(TIME_LIST_CLASS);
	labelBy(time.selectEl, timeLabel);
	const removeTime = timeBox.createEl('button', { cls: REMOVE_TIME_CLASS, attr: { 'aria-label': 'Remove time' } });
	setIcon(removeTime, 'x');
	const removeDate = el.createEl('button', { cls: REMOVE_DATE_CLASS, text: 'Remove date' });
	return { today, tomorrow, grid, timeRow, addTime, time, removeTime, removeDate };
}

function iconButton(parent: HTMLElement, cls: string, icon: string, text: string): HTMLElement {
	const button = parent.createEl('button', { cls });
	setIcon(button.createSpan({ cls: 'princelists-date-selector-icon' }), icon);
	button.createSpan({ text });
	return button;
}

// Refilled only when the times change, so an off-step time is one more entry, and an open list isn't
// rebuilt under the user. A list with focus keeps the time it shows while that is still in it.
function showTime(dropdown: DropdownComponent, time: string): void {
	const list = dropdown.selectEl;
	const shown = list.doc.activeElement === list ? list.value : time;
	const choices = timeChoices(time);
	if (choices.join() !== Array.from(list.options, (option) => option.value).join()) {
		list.empty();
		for (const choice of choices) dropdown.addOption(choice, formatTime(choice, getLanguage()));
	}
	dropdown.setValue(choices.includes(shown) ? shown : time);
}

// One write on the card's line, after which the selector shows the line as it reads (refreshCard), and
// `focusAfter` takes the focus the write's hiding a control took.
function writeLine(view: PrinceListView, change: (line: string) => string, focusAfter?: HTMLElement): void {
	const open = view.datePopover;
	if (!open || view.selected === null) return;
	queueLineEdit(view, view.selected, change, () => {
		if (focusAfter?.isShown() && focusLost(view, open)) focusAfter.focus();
	});
}

// Whether the popover is still open with focus on nothing, or on a control a write hid, rather than
// somewhere the user has gone. A modal keeps its focus, so no keyboard rises.
function focusLost(view: PrinceListView, open: DatePopover): boolean {
	const focused = open.el.doc.activeElement;
	const hidden = focused?.instanceOf(HTMLElement) === true && open.el.contains(focused) && !focused.isShown();
	const lost = focused === null || focused === open.el.doc.body || hidden;
	return view.datePopover === open && !open.modal && lost;
}

function whenButtonOf(view: PrinceListView): HTMLElement | null {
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
		this.setTitle('Date');
		this.fill(this.contentEl);
	}

	override onClose(): void {
		this.contentEl.empty();
		this.closed();
	}
}
