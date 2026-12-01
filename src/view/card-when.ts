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

/**
 * Notes a date picker that a key on `input` showed. Chromium shows one for Space, F4 or Alt+Down, after
 * the keydown, so its `:open` state is read a frame later.
 */
export function whenKeyDown(input: HTMLInputElement): void {
	if (!Platform.isDesktopApp) return;
	input.win.requestAnimationFrame(() => followIfShown(input));
}

// The inputs whose date picker shows. Chromium closes the picker on a press outside it before the page
// hears the press, and on Escape with no event, so its `:open` state is read each frame while it shows.
const shownPickers = new WeakSet<HTMLInputElement>();

function followIfShown(input: HTMLInputElement): void {
	if (CSS.supports('selector(:open)') && input.matches(':open')) followPicker(input);
}

function followPicker(input: HTMLInputElement): void {
	if (shownPickers.has(input)) return;
	shownPickers.add(input);
	const check = (): void => {
		if (!shownPickers.has(input)) return;
		if (input.matches(':open')) input.win.requestAnimationFrame(check);
		else shownPickers.delete(input);
	};
	input.win.requestAnimationFrame(check);
}

/** Whether `input`'s date picker showed until the event being handled, which may have closed it. */
export function pickerShowed(input: HTMLInputElement): boolean {
	return shownPickers.has(input);
}

/** Forgets that `input`'s date picker shows, once a press has closed it. */
export function forgetPicker(input: HTMLInputElement): void {
	shownPickers.delete(input);
}
