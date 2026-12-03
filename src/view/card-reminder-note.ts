import { timeOf, type Reminder } from '../core/reminder';

export const CARD_REMINDER_NOTE_CLASS = 'princelists-card-reminder-note';

export interface ReminderStatusInput {
	done: boolean;
	when: string | null;
	reminder: Reminder | null;
	defaultHour: string;
	calendarEnabled: boolean;
	outsideVault: boolean;
	now?: Date;
}

/**
 * Returns the muted status note for an open card, or null when none applies.
 * Precedence: outside-vault (when calendar is on) > calendar-off > past-time (open items only).
 */
export function reminderStatusNote(input: ReminderStatusInput): string | null {
	const { done, when, reminder, defaultHour, calendarEnabled, outsideVault, now = new Date() } = input;
	if (outsideVault && calendarEnabled && (when !== null || reminder !== null)) {
		return "Items in a list outside the vault don't reach the calendar.";
	}
	if (!calendarEnabled && reminder !== null) {
		return 'This reminder alerts only once calendar alerts are turned on in Settings.';
	}
	if (!done && reminder !== null && isReminderInPast(reminder, defaultHour, now)) {
		return "This reminder time is in the past and won't alert.";
	}
	return null;
}

export function buildCardReminderNote(container: HTMLElement): HTMLElement {
	const el = container.ownerDocument.createElement('div');
	el.classList.add(CARD_REMINDER_NOTE_CLASS);
	el.hidden = true;
	container.appendChild(el);
	return el;
}

export function showCardReminderNote(cardEl: HTMLElement, note: string | null): void {
	const el = cardEl.querySelector<HTMLElement>(`.${CARD_REMINDER_NOTE_CLASS}`);
	if (!el) return;
	if (note === null) {
		el.textContent = '';
		el.hidden = true;
	} else {
		el.textContent = note;
		el.hidden = false;
	}
}

function isReminderInPast(reminder: Reminder, defaultHour: string, now: Date): boolean {
	const [year = 0, month = 1, day = 1] = reminder.day.split('-').map(Number);
	const [hour = 0, minute = 0] = timeOf(reminder, defaultHour).split(':').map(Number);
	const target = new Date(0);
	target.setFullYear(year, month - 1, day);
	target.setHours(hour, minute, 0, 0);
	return target.getTime() < now.getTime();
}
