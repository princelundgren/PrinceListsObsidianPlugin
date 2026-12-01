import { Platform, setIcon } from 'obsidian';
import type { Reminder } from '../core/reminder';
import { dayOf } from '../core/when';
import type { Card } from './card';
import { newLabelId } from './dom';
import { addReminder, fillWhen } from './row-marks';

/** The date selector's date input. */
export const WHEN_INPUT_CLASS = 'princelists-when-input';
export const WHEN_BUTTON_CLASS = 'princelists-when-button';

/** Adds the card's When, which opens the date selector; call it after the repeat button. */
export function buildWhenButton(buttons: HTMLElement): void {
	buttons.createEl('button', { cls: WHEN_BUTTON_CLASS, attr: { 'aria-expanded': 'false' } });
}

/**
 * Shows the item's day on the card's When, or the calendar icon without one, and after it a `⏰`'s bell and time.
 * Its name, and so its tooltip, is "Date", as the repeat button's is "Repeat"; the day and time it shows describe it.
 */
export function showWhen(card: Card, day: string | null, reminder: Reminder | null, defaultTime: string): void {
	const button = card.el.querySelector<HTMLElement>(`.${WHEN_BUTTON_CLASS}`);
	if (!button) return;
	const today = dayOf(new Date());
	button.empty();
	if (day === null) setIcon(button, 'calendar');
	else fillWhen(button.createSpan(), day, today);
	if (reminder !== null) addReminder(button, reminder, day, today, defaultTime);
	button.toggleClass('is-dated', day !== null);
	button.setAttr('aria-label', 'Date');
	const shown = Array.from(button.querySelectorAll<HTMLElement>(':scope > span'));
	for (const el of shown) el.id = newLabelId();
	if (shown.length > 0) button.setAttr('aria-describedby', shown.map((el) => el.id).join(' '));
	else button.removeAttribute('aria-describedby');
}

// Chromium opens a date input's picker only from its own calendar icon, so a click anywhere on the
// input opens it here; Safari on iOS opens it on a tap and has no showPicker().
export function whenClick(input: HTMLInputElement): void {
	if (!Platform.isDesktopApp) return;
	input.showPicker();
	followIfShown(input);
}

/** A date input, whose picker can show, or a select, whose list can. */
type PickerField = HTMLInputElement | HTMLSelectElement;

/**
 * Notes a picker that a key or a press on `field` showed. Chromium shows a date picker for Space, F4 or
 * Alt+Down, and a select's list for those or a press, after the event, so its `:open` state is read a
 * frame later.
 */
export function followPickerShownBy(field: PickerField): void {
	if (!Platform.isDesktopApp) return;
	field.win.requestAnimationFrame(() => followIfShown(field));
}

// The fields whose picker shows. Chromium closes the picker on a press outside it before the page
// hears the press, and on Escape with no event, so its `:open` state is read each frame while it shows.
const shownPickers = new WeakSet<PickerField>();

function followIfShown(field: PickerField): void {
	if (CSS.supports('selector(:open)') && field.matches(':open')) followPicker(field);
}

function followPicker(field: PickerField): void {
	if (shownPickers.has(field)) return;
	shownPickers.add(field);
	const check = (): void => {
		if (!shownPickers.has(field)) return;
		if (field.matches(':open')) field.win.requestAnimationFrame(check);
		else shownPickers.delete(field);
	};
	field.win.requestAnimationFrame(check);
}

/** Whether `field`'s picker showed until the event being handled, which may have closed it. */
export function pickerShowed(field: PickerField): boolean {
	return shownPickers.has(field);
}

/** Forgets that `field`'s picker shows, once a press has closed it. */
export function forgetPicker(field: PickerField): void {
	shownPickers.delete(field);
}
