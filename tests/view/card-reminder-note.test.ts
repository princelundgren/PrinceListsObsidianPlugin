// @vitest-environment jsdom
import './obsidian-dom';
import { describe, expect, test } from 'vitest';
import {
	buildCardReminderNote,
	CARD_REMINDER_NOTE_CLASS,
	reminderStatusNote,
	showCardReminderNote,
} from '../../src/view/card-reminder-note';

const now = new Date(2026, 11, 4, 14, 30); // 2026-12-04 14:30 local

describe('reminderStatusNote', () => {
	test('returns null when item has no date or reminder', () => {
		expect(reminderStatusNote({
			done: false,
			when: null,
			reminder: null,
			defaultHour: '09:00',
			calendarEnabled: true,
			outsideVault: true,
			now,
		})).toBeNull();
	});

	test('outside-vault note takes precedence when calendar is enabled and item has a date', () => {
		const note = reminderStatusNote({
			done: false,
			when: '2026-12-03',
			reminder: { day: '2026-12-03', time: '08:00' },
			defaultHour: '09:00',
			calendarEnabled: true,
			outsideVault: true,
			now,
		});
		expect(note).toContain('outside the vault');

		// Outside-vault item with When only (no ⏰) still shows outside-vault note while calendar is on.
		expect(reminderStatusNote({
			done: false,
			when: '2026-12-05',
			reminder: null,
			defaultHour: '09:00',
			calendarEnabled: true,
			outsideVault: true,
			now,
		})).toContain('outside the vault');

		// Outside-vault item with When only while calendar is off shows no note.
		expect(reminderStatusNote({
			done: false,
			when: '2026-12-05',
			reminder: null,
			defaultHour: '09:00',
			calendarEnabled: false,
			outsideVault: true,
			now,
		})).toBeNull();
	});

	test('returns null when calendar sync is off, even for items with a reminder or outside the vault', () => {
		const note = reminderStatusNote({
			done: false,
			when: '2026-12-04',
			reminder: { day: '2026-12-04', time: '08:00' },
			defaultHour: '09:00',
			calendarEnabled: false,
			outsideVault: true,
			now,
		});
		expect(note).toBeNull();
	});

	test('past-time note shows for open items with a past ⏰ when calendar is on and in vault', () => {
		const past = reminderStatusNote({
			done: false,
			when: '2026-12-04',
			reminder: { day: '2026-12-04', time: '14:29' },
			defaultHour: '09:00',
			calendarEnabled: true,
			outsideVault: false,
			now,
		});
		expect(past).toContain('in the past');

		// Future time -> no note
		expect(reminderStatusNote({
			done: false,
			when: '2026-12-04',
			reminder: { day: '2026-12-04', time: '14:31' },
			defaultHour: '09:00',
			calendarEnabled: true,
			outsideVault: false,
			now,
		})).toBeNull();

		// Date-only ⏰ uses defaultHour for past check (09:00 < 14:30)
		expect(reminderStatusNote({
			done: false,
			when: '2026-12-04',
			reminder: { day: '2026-12-04', time: null },
			defaultHour: '09:00',
			calendarEnabled: true,
			outsideVault: false,
			now,
		})).toContain('in the past');

		// Done item -> no note even when outside vault, calendar is off, or reminder is in the past
		expect(reminderStatusNote({
			done: true,
			when: '2026-12-04',
			reminder: { day: '2026-12-04', time: '08:00' },
			defaultHour: '09:00',
			calendarEnabled: true,
			outsideVault: false,
			now,
		})).toBeNull();
		expect(reminderStatusNote({
			done: true,
			when: '2026-12-04',
			reminder: { day: '2026-12-04', time: '08:00' },
			defaultHour: '09:00',
			calendarEnabled: true,
			outsideVault: true,
			now,
		})).toBeNull();
		expect(reminderStatusNote({
			done: true,
			when: '2026-12-04',
			reminder: { day: '2026-12-04', time: '08:00' },
			defaultHour: '09:00',
			calendarEnabled: false,
			outsideVault: false,
			now,
		})).toBeNull();
	});

	test('showCardReminderNote toggles hidden attribute and text in the DOM', () => {
		const container = document.createElement('div');
		const noteEl = buildCardReminderNote(container);
		expect(noteEl.classList.contains(CARD_REMINDER_NOTE_CLASS)).toBe(true);
		expect(noteEl.hidden).toBe(true);

		showCardReminderNote(container, 'This reminder time is in the past.');
		expect(noteEl.hidden).toBe(false);
		expect(noteEl.textContent).toBe('This reminder time is in the past.');

		showCardReminderNote(container, null);
		expect(noteEl.hidden).toBe(true);
		expect(noteEl.textContent).toBe('');
	});
});
