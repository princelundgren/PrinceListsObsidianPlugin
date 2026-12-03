import { getLanguage, setIcon } from 'obsidian';
import { dayColor } from '../core/day-color';
import { rowDay, type OverdueStyle } from '../core/overdue';
import { reminderLabel, type Reminder } from '../core/reminder';
import { TAG_COLORS, type TagColor } from '../core/tag-color';
import { THEME_COLORS, type ThemeColor } from '../core/theme-color';
import { dayLabel } from '../core/when';

const STAR_CLASS = 'princelists-star';

export function addStar(rowEl: HTMLElement): void {
	setIcon(rowEl.createSpan({ cls: STAR_CLASS }), 'star');
}

/** Gives the stars under `rootEl` the settings' star color: a row's, the card's and the starred-only toggle's. */
export function showStarColor(rootEl: HTMLElement, color: ThemeColor): void {
	for (const each of THEME_COLORS) rootEl.toggleClass(`princelists-star-color-${each}`, each === color);
}

/** Gives the tag pills under `rootEl` the settings' tag color. */
export function showTagColor(rootEl: HTMLElement, color: TagColor): void {
	for (const each of TAG_COLORS) rootEl.toggleClass(`princelists-tag-color-${each}`, each === color);
}

/** The `Repeats` icon, just before the row's day, or at the row's end when it shows none. */
export function addRepeat(rowEl: HTMLElement): void {
	const icon = rowEl.createSpan({ cls: 'princelists-repeat', attr: { 'aria-label': 'Repeats' } });
	setIcon(icon, 'repeat');
	const when = rowEl.querySelector(':scope > .princelists-when');
	if (when) rowEl.insertBefore(icon, when);
}

/**
 * The row's day at its end, in the color `style` gives an overdue day, today's or a later one. An overdue item's
 * shows the label `style` names, with "Overdue" and the plain label for screen readers in place of
 * what's shown.
 */
export function addWhen(rowEl: HTMLElement, day: string, today: string, done: boolean, style: OverdueStyle): void {
	const el = rowEl.createSpan({ cls: 'princelists-when' });
	const color = dayColor(day, today, done, style);
	if (color !== 'none') el.addClass(`princelists-when-${color}`);
	const { shown, spoken } = rowDay(day, today, done, style.label, getLanguage());
	if (spoken === null) {
		el.setText(shown);
		return;
	}
	el.createSpan({ text: shown, attr: { 'aria-hidden': 'true' } });
	el.createSpan({ cls: 'princelists-spoken', text: spoken });
}

/**
 * The reminder's time right after the row's day, or at the row's end when it shows none, as
 * `reminderLabel`; a screen reader hears "Reminder" and the label.
 */
export function addReminder(rowEl: HTMLElement, reminder: Reminder, when: string | null, today: string, defaultTime: string): void {
	const el = rowEl.createSpan({ cls: 'princelists-reminder' });
	const label = reminderLabel(reminder, when, today, getLanguage(), defaultTime);
	el.createSpan({ text: label, attr: { 'aria-hidden': 'true' } });
	el.createSpan({ cls: 'princelists-spoken', text: `Reminder ${label}` });
	rowEl.querySelector(':scope > .princelists-when')?.after(el);
}

/** The card's day: the plain label, whether or not the item is overdue. */
export function fillWhen(el: HTMLElement, day: string, today: string): void {
	el.setText(dayLabel(day, today, getLanguage()));
}

/**
 * Adds a chip per tag in `tags`, as `#tag`, each after a space, so they follow the title's text and
 * wrap as words do; nothing for no tags. A chip takes no listener: a click reaches the row's.
 */
export function addTags(parent: HTMLElement, tags: readonly string[]): void {
	if (tags.length === 0) return;
	const strip = parent.createSpan({ cls: 'princelists-tags' });
	for (const tag of tags) {
		strip.appendText(' ');
		strip.createSpan({ cls: 'princelists-tag', text: `#${tag}` });
	}
}
