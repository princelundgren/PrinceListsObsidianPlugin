import { describe, expect, test } from 'vitest';
import {
	ALARM_UID,
	buildEventIcs,
	mergeEventIcs,
	parseEventIcs,
} from '../../src/core/calendar-ics';
import type { DesiredEvent } from '../../src/core/calendar-items';

const sampleEvent = (overrides: Partial<DesiredEvent> = {}): DesiredEvent => ({
	id: 'pl1-abc123',
	summary: 'Call dentist',
	day: '2026-12-05',
	time: '14:30',
	atDefaultHour: false,
	description: 'obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
	pastDays: -1,
	...overrides,
});

const fixedNow = new Date('2026-12-04T12:00:00Z');

describe('buildEventIcs and parseEventIcs', () => {
	test('builds floating DTSTART, DURATION:PT15M, TRANSP:TRANSPARENT, and pl1-alarm VALARM', () => {
		const ics = buildEventIcs(sampleEvent(), fixedNow);
		expect(ics).toContain('DTSTART:20261205T143000');
		expect(ics).not.toMatch(/DTSTART[^:\r\n]*TZID=/);
		expect(ics).not.toMatch(/DTSTART:[^\r\n]*Z/);
		expect(ics).toContain('DURATION:PT15M');
		expect(ics).toContain('TRANSP:TRANSPARENT');
		expect(ics).toContain(`UID:${ALARM_UID}`);
		expect(ics).toContain('TRIGGER:PT0S');

		expect(parseEventIcs(ics)).toEqual({
			id: 'pl1-abc123',
			summary: 'Call dentist',
			day: '2026-12-05',
			time: '14:30',
			description: 'obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
			triggerSeconds: 0,
			hasAlarm: true,
		});
	});

	test('escapes commas, semicolons, newlines and folds >75-octet Unicode/emoji summaries (edge case 33)', () => {
		const tricky = 'Buy apples, pears; milk & café ☕🎉 — ' + 'émoji🚀'.repeat(15) + '\nSecond line';
		const ics = buildEventIcs(sampleEvent({ summary: tricky }), fixedNow);

		// RFC 5545 line folding: no line exceeds 75 octets (excluding CRLF).
		for (const line of ics.split(/\r?\n/)) {
			expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
		}
		expect(parseEventIcs(ics)?.summary).toBe(tricky);
	});

	test('returns null for invalid or empty iCalendar input', () => {
		expect(parseEventIcs('not valid ics')).toBeNull();
		expect(parseEventIcs('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR')).toBeNull();
	});
});

describe('mergeEventIcs', () => {
	test('returns changed: false when nothing PrinceLists owns differs', () => {
		const existing = buildEventIcs(sampleEvent(), fixedNow);
		const result = mergeEventIcs(existing, sampleEvent(), { now: fixedNow });
		expect(result.changed).toBe(false);
		expect(result.ics).toBe(existing);
	});

	test('preserves extra properties and user alarms while updating PrinceLists fields', () => {
		const existing = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Test//Test//EN',
			'BEGIN:VEVENT',
			'UID:pl1-abc123',
			'DTSTAMP:20261204T120000Z',
			'DTSTART:20261205T143000',
			'DURATION:PT15M',
			'TRANSP:TRANSPARENT',
			'SUMMARY:Old title',
			'DESCRIPTION:obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
			'LOCATION:Downtown clinic',
			'X-APPLE-TRAVEL-ADVISORY-BEHAVIOR:AUTOMATIC',
			'BEGIN:VALARM',
			'ACTION:DISPLAY',
			'TRIGGER:PT0S',
			'DESCRIPTION:Old title',
			`UID:${ALARM_UID}`,
			'END:VALARM',
			'BEGIN:VALARM',
			'ACTION:DISPLAY',
			'TRIGGER:-PT15M',
			'DESCRIPTION:User reminder',
			'UID:user-custom-alarm',
			'END:VALARM',
			'END:VEVENT',
			'END:VCALENDAR',
		].join('\r\n');

		const result = mergeEventIcs(existing, sampleEvent({ summary: 'New title' }), { now: fixedNow });
		expect(result.changed).toBe(true);
		expect(result.ics).toContain('LOCATION:Downtown clinic');
		expect(result.ics).toContain('X-APPLE-TRAVEL-ADVISORY-BEHAVIOR:AUTOMATIC');
		expect(result.ics).toContain('UID:user-custom-alarm');
		expect(result.ics).toContain('TRIGGER:-PT15M');
		expect(parseEventIcs(result.ics)?.summary).toBe('New title');
	});

	test('leaves DTSTART hour, ACKNOWLEDGED, and snooze alarms untouched for atDefaultHour unless forceDefaultHour is true (edges 23, 24)', () => {
		const existing = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Test//Test//EN',
			'BEGIN:VEVENT',
			'UID:pl1-abc123',
			'DTSTAMP:20261204T120000Z',
			'DTSTART:20261205T080000',
			'DURATION:PT15M',
			'TRANSP:TRANSPARENT',
			'SUMMARY:Call dentist',
			'DESCRIPTION:obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
			'BEGIN:VALARM',
			'ACTION:DISPLAY',
			'TRIGGER:PT0S',
			'DESCRIPTION:Call dentist',
			`UID:${ALARM_UID}`,
			'ACKNOWLEDGED:20261205T080500Z',
			'END:VALARM',
			'BEGIN:VALARM',
			'ACTION:DISPLAY',
			'TRIGGER;VALUE=DATE-TIME:20261205T081500Z',
			'DESCRIPTION:Snoozed',
			`RELATED-TO:${ALARM_UID}`,
			'UID:snooze-1',
			'END:VALARM',
			'END:VEVENT',
			'END:VCALENDAR',
		].join('\r\n');

		const desiredDefault = sampleEvent({ time: '10:00', atDefaultHour: true });

		// Normal update: same day, atDefaultHour -> untouched!
		const kept = mergeEventIcs(existing, desiredDefault, { now: fixedNow });
		expect(kept.changed).toBe(false);
		expect(kept.ics).toContain('DTSTART:20261205T080000');
		expect(kept.ics).toContain('ACKNOWLEDGED:20261205T080500Z');
		expect(kept.ics).toContain('UID:snooze-1');

		// Default-hour change: forceDefaultHour -> moves time and drops ACKNOWLEDGED & snooze!
		const forced = mergeEventIcs(existing, desiredDefault, { forceDefaultHour: true, now: fixedNow });
		expect(forced.changed).toBe(true);
		expect(forced.ics).toContain('DTSTART:20261205T100000');
		expect(forced.ics).not.toContain('ACKNOWLEDGED');
		expect(forced.ics).not.toContain('UID:snooze-1');
	});

	test('replaces DTEND with DURATION:PT15M when moving DTSTART', () => {
		const existing = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Test//Test//EN',
			'BEGIN:VEVENT',
			'UID:pl1-abc123',
			'DTSTAMP:20261204T120000Z',
			'DTSTART:20261205T143000',
			'DTEND:20261205T144500',
			'TRANSP:TRANSPARENT',
			'SUMMARY:Call dentist',
			'DESCRIPTION:obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
			'BEGIN:VALARM',
			'ACTION:DISPLAY',
			'TRIGGER:PT0S',
			'DESCRIPTION:Call dentist',
			`UID:${ALARM_UID}`,
			'END:VALARM',
			'END:VEVENT',
			'END:VCALENDAR',
		].join('\r\n');

		const moved = mergeEventIcs(existing, sampleEvent({ time: '16:00' }), { now: fixedNow });
		expect(moved.changed).toBe(true);
		expect(moved.ics).toContain('DTSTART:20261205T160000');
		expect(moved.ics).toContain('DURATION:PT15M');
		expect(moved.ics).not.toContain('DTEND');
	});

	test('recreates pl1-alarm if deleted in the calendar app', () => {
		const existing = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Test//Test//EN',
			'BEGIN:VEVENT',
			'UID:pl1-abc123',
			'DTSTAMP:20261204T120000Z',
			'DTSTART:20261205T143000',
			'DURATION:PT15M',
			'TRANSP:TRANSPARENT',
			'SUMMARY:Call dentist',
			'DESCRIPTION:obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
			'END:VEVENT',
			'END:VCALENDAR',
		].join('\r\n');

		const restored = mergeEventIcs(existing, sampleEvent(), { now: fixedNow });
		expect(restored.changed).toBe(true);
		expect(parseEventIcs(restored.ics)?.hasAlarm).toBe(true);
		expect(parseEventIcs(restored.ics)?.triggerSeconds).toBe(0);
	});

	test('keeps ACKNOWLEDGED and snooze alarm when only SUMMARY changes (edge case 22)', () => {
		const existing = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Test//Test//EN',
			'BEGIN:VEVENT',
			'UID:pl1-abc123',
			'DTSTAMP:20261204T120000Z',
			'DTSTART:20261205T143000',
			'DURATION:PT15M',
			'TRANSP:TRANSPARENT',
			'SUMMARY:Old title',
			'DESCRIPTION:obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
			'BEGIN:VALARM',
			'ACTION:DISPLAY',
			'TRIGGER:PT0S',
			'DESCRIPTION:Old title',
			`UID:${ALARM_UID}`,
			'ACKNOWLEDGED:20261205T143500Z',
			'END:VALARM',
			'BEGIN:VALARM',
			'ACTION:DISPLAY',
			'TRIGGER;VALUE=DATE-TIME:20261205T144500Z',
			'DESCRIPTION:Snoozed',
			`RELATED-TO:${ALARM_UID}`,
			'UID:snooze-1',
			'END:VALARM',
			'END:VEVENT',
			'END:VCALENDAR',
		].join('\r\n');

		const renamed = mergeEventIcs(existing, sampleEvent({ summary: 'New title' }), { now: fixedNow });
		expect(renamed.changed).toBe(true);
		expect(renamed.ics).toContain('ACKNOWLEDGED:20261205T143500Z');
		expect(renamed.ics).toContain('UID:snooze-1');
	});

	test('parseEventIcs flags all-day events as having no timed alarm', () => {
		const uid = `pl1-${'a'.repeat(64)}`;
		const allDayIcs = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Test//Test//EN',
			'BEGIN:VEVENT',
			`UID:${uid}`,
			'DTSTAMP:20261204T120000Z',
			'DTSTART;VALUE=DATE:20261205',
			'TRANSP:TRANSPARENT',
			'SUMMARY:Call dentist',
			'DESCRIPTION:obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
			'BEGIN:VALARM',
			'ACTION:DISPLAY',
			'TRIGGER:PT0S',
			'DESCRIPTION:Call dentist',
			`UID:${ALARM_UID}`,
			'END:VALARM',
			'END:VEVENT',
			'END:VCALENDAR',
		].join('\r\n');

		const parsed = parseEventIcs(allDayIcs);
		expect(parsed?.id).toBe(uid);
		expect(parsed?.hasAlarm).toBe(false);
		expect(parsed?.triggerSeconds).toBeNull();
	});

	test('mergeEventIcs restores all-day default-hour events with DURATION:PT15M', () => {
		const uid = `pl1-${'a'.repeat(64)}`;
		const allDayIcs = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Test//Test//EN',
			'BEGIN:VEVENT',
			`UID:${uid}`,
			'DTSTAMP:20261204T120000Z',
			'DTSTART;VALUE=DATE:20261205',
			'TRANSP:TRANSPARENT',
			'SUMMARY:Call dentist',
			'DESCRIPTION:obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
			'END:VEVENT',
			'END:VCALENDAR',
		].join('\r\n');

		const restored = mergeEventIcs(allDayIcs, sampleEvent({ id: uid, time: '09:00', atDefaultHour: true }), { now: fixedNow });
		expect(restored.changed).toBe(true);
		expect(restored.ics).toContain('DTSTART:20261205T090000');
		expect(restored.ics).toContain('DURATION:PT15M');
	});

	test('mergeEventIcs resets DURATION:P1D to DURATION:PT15M when restoring an all-day event', () => {
		const uid = `pl1-${'d'.repeat(64)}`;
		const allDayP1DIcs = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Test//Test//EN',
			'BEGIN:VEVENT',
			`UID:${uid}`,
			'DTSTAMP:20261204T120000Z',
			'DTSTART;VALUE=DATE:20261205',
			'DURATION:P1D',
			'TRANSP:TRANSPARENT',
			'SUMMARY:Call dentist',
			'DESCRIPTION:obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
			'END:VEVENT',
			'END:VCALENDAR',
		].join('\r\n');

		const restored = mergeEventIcs(allDayP1DIcs, sampleEvent({ id: uid, time: '09:00', atDefaultHour: true }), { now: fixedNow });
		expect(restored.changed).toBe(true);
		expect(restored.ics).toContain('DTSTART:20261205T090000');
		expect(restored.ics).toContain('DURATION:PT15M');
		expect(restored.ics).not.toContain('DURATION:P1D');
	});

	test('mergeEventIcs adds DURATION:PT15M when updating start on an event with neither DTEND nor DURATION', () => {
		const uid = `pl1-${'b'.repeat(64)}`;
		const noDurationIcs = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Test//Test//EN',
			'BEGIN:VEVENT',
			`UID:${uid}`,
			'DTSTAMP:20261204T120000Z',
			'DTSTART:20261205T100000',
			'TRANSP:TRANSPARENT',
			'SUMMARY:Call dentist',
			'DESCRIPTION:obsidian://open?vault=My%20Vault&file=Lists%2FHealth.md',
			'END:VEVENT',
			'END:VCALENDAR',
		].join('\r\n');

		const restored = mergeEventIcs(noDurationIcs, sampleEvent({ id: uid, time: '14:30', atDefaultHour: false }), { now: fixedNow });
		expect(restored.changed).toBe(true);
		expect(restored.ics).toContain('DTSTART:20261205T143000');
		expect(restored.ics).toContain('DURATION:PT15M');
	});
});
