import { describe, expect, it } from 'vitest';
import { diffServerEvents } from '../../src/core/calendar-diff';
import type { DesiredEvent } from '../../src/core/calendar-items';
import {
	addMinutesToLocalDateTime,
	extractGoogleCalendarMarker,
	fromGoogleEventId,
	mergeGoogleEvent,
	toGoogleEventBody,
	toGoogleEventId,
	toServerEventSummary,
	type GoogleEventResource,
} from '../../src/core/google-calendar-map';

const DIGEST = '0123456789abcdef'.repeat(4);
const PL_ID = `pl1-${DIGEST}`;
const GOOGLE_ID = `pl1${DIGEST}`;
const TIME_ZONE = 'Europe/Stockholm';

function desired(overrides: Partial<DesiredEvent> = {}): DesiredEvent {
	return {
		id: PL_ID,
		summary: 'Buy milk',
		day: '2026-12-05',
		time: '09:00',
		atDefaultHour: true,
		description: 'obsidian://open?vault=Demo&file=Groceries.md',
		pastDays: 0,
		...overrides,
	};
}

describe('Google Calendar event ID mapping', () => {
	it('converts pl1-<64 hex> to base32hex pl1<64 hex> and back bijectively', () => {
		expect(toGoogleEventId(PL_ID)).toBe(GOOGLE_ID);
		expect(fromGoogleEventId(GOOGLE_ID)).toBe(PL_ID);
	});

	it('prefers valid extendedProperties.private.princeListsId over googleId', () => {
		const altDigest = 'fedcba9876543210'.repeat(4);
		const altPlId = `pl1-${altDigest}`;
		expect(fromGoogleEventId('opaque-google-id', altPlId)).toBe(altPlId);
	});

	it('rejects malformed pl1 IDs and returns null for non-PrinceLists Google IDs', () => {
		expect(() => toGoogleEventId('pl1-short')).toThrow();
		expect(() => toGoogleEventId(`pl1-${'A'.repeat(64)}`)).toThrow();
		expect(fromGoogleEventId('regular-event-id')).toBeNull();
		expect(fromGoogleEventId('pl1-with-hyphen')).toBeNull();
		expect(fromGoogleEventId(undefined, 'not-a-pl-id')).toBeNull();
	});
});

describe('extractGoogleCalendarMarker', () => {
	it('extracts strict princelists-<16 lowercase hex> from description', () => {
		expect(extractGoogleCalendarMarker('PrinceLists calendar (princelists-0123456789abcdef)')).toBe(
			'princelists-0123456789abcdef',
		);
		expect(extractGoogleCalendarMarker('princelists-fedcba9876543210')).toBe('princelists-fedcba9876543210');
	});

	it('rejects uppercase hex, wrong length, or embedded prefix/suffix', () => {
		expect(extractGoogleCalendarMarker('princelists-0123456789ABCDEF')).toBeNull();
		expect(extractGoogleCalendarMarker('princelists-0123456789abcde')).toBeNull();
		expect(extractGoogleCalendarMarker('princelists-0123456789abcdef0')).toBeNull();
		expect(extractGoogleCalendarMarker('xprincelists-0123456789abcdef')).toBeNull();
		expect(extractGoogleCalendarMarker(undefined)).toBeNull();
	});
});

describe('addMinutesToLocalDateTime', () => {
	it('adds minutes within the same day', () => {
		expect(addMinutesToLocalDateTime('2026-12-05', '09:00', 15)).toEqual({
			day: '2026-12-05',
			time: '09:15',
		});
	});

	it('rolls over midnight, month, leap year, and year boundaries', () => {
		expect(addMinutesToLocalDateTime('2026-12-05', '23:50', 15)).toEqual({
			day: '2026-12-06',
			time: '00:05',
		});
		expect(addMinutesToLocalDateTime('2026-01-31', '23:55', 15)).toEqual({
			day: '2026-02-01',
			time: '00:10',
		});
		expect(addMinutesToLocalDateTime('2024-02-28', '23:50', 15)).toEqual({
			day: '2024-02-29',
			time: '00:05',
		});
		expect(addMinutesToLocalDateTime('2026-02-28', '23:50', 15)).toEqual({
			day: '2026-03-01',
			time: '00:05',
		});
		expect(addMinutesToLocalDateTime('2026-12-31', '23:50', 15)).toEqual({
			day: '2027-01-01',
			time: '00:05',
		});
		expect(addMinutesToLocalDateTime('0050-12-31', '23:50', 15)).toEqual({
			day: '0051-01-01',
			time: '00:05',
		});
	});
});

describe('toGoogleEventBody', () => {
	it('builds a 15-minute transparent timed event with popup 0 reminder and princeListsId', () => {
		const body = toGoogleEventBody(desired({ day: '2026-12-31', time: '23:50' }), TIME_ZONE);
		expect(body).toEqual({
			id: GOOGLE_ID,
			summary: 'Buy milk',
			description: 'obsidian://open?vault=Demo&file=Groceries.md',
			start: { dateTime: '2026-12-31T23:50:00', timeZone: TIME_ZONE },
			end: { dateTime: '2027-01-01T00:05:00', timeZone: TIME_ZONE },
			transparency: 'transparent',
			reminders: {
				useDefault: false,
				overrides: [{ method: 'popup', minutes: 0 }],
			},
			extendedProperties: {
				private: { princeListsId: PL_ID },
			},
		});
	});
});

describe('mergeGoogleEvent', () => {
	function existingEvent(overrides: Partial<GoogleEventResource> = {}): GoogleEventResource {
		return {
			id: GOOGLE_ID,
			status: 'confirmed',
			summary: 'Buy milk',
			description: 'obsidian://open?vault=Demo&file=Groceries.md',
			start: { dateTime: '2026-12-05T09:00:00+01:00', timeZone: TIME_ZONE },
			end: { dateTime: '2026-12-05T09:15:00+01:00', timeZone: TIME_ZONE },
			transparency: 'transparent',
			reminders: {
				useDefault: false,
				overrides: [{ method: 'popup', minutes: 0 }],
			},
			extendedProperties: {
				private: { princeListsId: PL_ID, customKey: 'keep-me' },
			},
			location: 'Corner shop',
			...overrides,
		};
	}

	it('reports changed: false when nothing PrinceLists owns differs', () => {
		const result = mergeGoogleEvent(existingEvent(), desired(), TIME_ZONE);
		expect(result.changed).toBe(false);
		expect(result.body.location).toBe('Corner shop');
		expect(result.body.extendedProperties.private.customKey).toBe('keep-me');
	});

	it('preserves user-moved time on same day when atDefaultHour is true unless forceDefaultHour is set', () => {
		const moved = existingEvent({
			start: { dateTime: '2026-12-05T14:30:00+01:00', timeZone: TIME_ZONE },
			end: { dateTime: '2026-12-05T14:45:00+01:00', timeZone: TIME_ZONE },
		});

		const kept = mergeGoogleEvent(moved, desired({ time: '09:00', atDefaultHour: true }), TIME_ZONE);
		expect(kept.changed).toBe(false);
		expect(kept.body.start.dateTime).toBe('2026-12-05T14:30:00+01:00');

		const forced = mergeGoogleEvent(
			moved,
			desired({ time: '09:00', atDefaultHour: true }),
			TIME_ZONE,
			{ forceDefaultHour: true },
		);
		expect(forced.changed).toBe(true);
		expect(forced.body.start).toEqual({ dateTime: '2026-12-05T09:00:00', timeZone: TIME_ZONE });
		expect(forced.body.end).toEqual({ dateTime: '2026-12-05T09:15:00', timeZone: TIME_ZONE });
	});

	it('restores all-day start.date events back to timed events even when atDefaultHour is true', () => {
		const allDay = existingEvent({
			start: { date: '2026-12-05' },
			end: { date: '2026-12-06' },
		});
		const result = mergeGoogleEvent(allDay, desired({ atDefaultHour: true }), TIME_ZONE);
		expect(result.changed).toBe(true);
		expect(result.body.start).toEqual({ dateTime: '2026-12-05T09:00:00', timeZone: TIME_ZONE });
		expect(result.body.end).toEqual({ dateTime: '2026-12-05T09:15:00', timeZone: TIME_ZONE });
		expect('date' in result.body.start).toBe(false);
	});

	it('revives cancelled tombstones with status: confirmed', () => {
		const cancelled = existingEvent({ status: 'cancelled' });
		const result = mergeGoogleEvent(cancelled, desired(), TIME_ZONE);
		expect(result.changed).toBe(true);
		expect(result.body.status).toBe('confirmed');
	});

	it('preserves user reminders deduplicated and capped at 5 entries including popup 0', () => {
		const withMany = existingEvent({
			reminders: {
				useDefault: false,
				overrides: [
					{ method: 'email', minutes: 10 },
					{ method: 'popup', minutes: 15 },
					{ method: 'email', minutes: 10 }, // duplicate
					{ method: 'popup', minutes: 30 },
					{ method: 'email', minutes: 60 },
					{ method: 'popup', minutes: 120 }, // exceeds cap of 4 extra
				],
			},
		});
		const result = mergeGoogleEvent(withMany, desired(), TIME_ZONE);
		expect(result.changed).toBe(true);
		expect(result.body.reminders).toEqual({
			useDefault: false,
			overrides: [
				{ method: 'popup', minutes: 0 },
				{ method: 'email', minutes: 10 },
				{ method: 'popup', minutes: 15 },
				{ method: 'popup', minutes: 30 },
				{ method: 'email', minutes: 60 },
			],
		});
	});

	it('reports changed: false when user reminders already fit and changed: true when useDefault is true', () => {
		const fitting = existingEvent({
			reminders: {
				useDefault: false,
				overrides: [
					{ method: 'popup', minutes: 0 },
					{ method: 'email', minutes: 10 },
				],
			},
		});
		expect(mergeGoogleEvent(fitting, desired(), TIME_ZONE).changed).toBe(false);

		const defaultOnly = existingEvent({ reminders: { useDefault: true } });
		const merged = mergeGoogleEvent(defaultOnly, desired(), TIME_ZONE);
		expect(merged.changed).toBe(true);
		expect(merged.body.reminders).toEqual({
			useDefault: false,
			overrides: [{ method: 'popup', minutes: 0 }],
		});
	});

	it('updates start when day differs, atDefaultHour is false, or start.dateTime is malformed', () => {
		const differentDay = existingEvent({
			start: { dateTime: '2026-12-06T14:30:00+01:00', timeZone: TIME_ZONE },
			end: { dateTime: '2026-12-06T14:45:00+01:00', timeZone: TIME_ZONE },
		});
		expect(mergeGoogleEvent(differentDay, desired({ day: '2026-12-05', atDefaultHour: true }), TIME_ZONE).changed).toBe(true);

		const movedSameDay = existingEvent({
			start: { dateTime: '2026-12-05T14:30:00+01:00', timeZone: TIME_ZONE },
			end: { dateTime: '2026-12-05T14:45:00+01:00', timeZone: TIME_ZONE },
		});
		expect(mergeGoogleEvent(movedSameDay, desired({ time: '09:00', atDefaultHour: false }), TIME_ZONE).changed).toBe(true);

		const malformed = existingEvent({
			start: { dateTime: 'not-a-timestamp', timeZone: TIME_ZONE },
			end: { dateTime: '2026-12-05T09:15:00+01:00', timeZone: TIME_ZONE },
		});
		const repaired = mergeGoogleEvent(malformed, desired(), TIME_ZONE);
		expect(repaired.changed).toBe(true);
		expect(repaired.body.start).toEqual({ dateTime: '2026-12-05T09:00:00', timeZone: TIME_ZONE });
	});
});

describe('toServerEventSummary', () => {
	it('maps a timed PrinceLists event with popup 0 reminder', () => {
		const summary = toServerEventSummary({
			id: GOOGLE_ID,
			status: 'confirmed',
			summary: 'Buy milk',
			description: 'obsidian://open?vault=Demo&file=Groceries.md',
			start: { dateTime: '2026-12-05T09:00:00+01:00', timeZone: TIME_ZONE },
			end: { dateTime: '2026-12-05T09:15:00+01:00', timeZone: TIME_ZONE },
			reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
		});
		expect(summary).toEqual({
			id: PL_ID,
			summary: 'Buy milk',
			day: '2026-12-05',
			time: '09:00',
			description: 'obsidian://open?vault=Demo&file=Groceries.md',
			hasAlarm: true,
			triggerSeconds: 0,
		});
	});

	it('maps non-zero popup reminder and missing/default reminders', () => {
		const shifted = toServerEventSummary({
			id: GOOGLE_ID,
			start: { dateTime: '2026-12-05T09:00:00+01:00' },
			reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 15 }] },
		});
		expect(shifted?.hasAlarm).toBe(true);
		expect(shifted?.triggerSeconds).toBe(-900);

		const defaultRem = toServerEventSummary({
			id: GOOGLE_ID,
			start: { dateTime: '2026-12-05T09:00:00+01:00' },
			reminders: { useDefault: true },
		});
		expect(defaultRem?.hasAlarm).toBe(false);
		expect(defaultRem?.triggerSeconds).toBeNull();
	});

	it('flags all-day start.date events so diffServerEvents restores them as timed', () => {
		const summary = toServerEventSummary({
			id: GOOGLE_ID,
			summary: 'Buy milk',
			description: 'obsidian://open?vault=Demo&file=Groceries.md',
			start: { date: '2026-12-05' },
			end: { date: '2026-12-06' },
			reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
		});
		expect(summary).not.toBeNull();
		const ops = diffServerEvents([desired({ atDefaultHour: true })], [summary!]);
		expect(ops).toEqual([{ kind: 'update', event: desired({ atDefaultHour: true }) }]);
	});

	it('returns null for cancelled or non-PrinceLists events', () => {
		expect(toServerEventSummary({ id: GOOGLE_ID, status: 'cancelled', start: { dateTime: '2026-12-05T09:00:00Z' } })).toBeNull();
		expect(toServerEventSummary({ id: 'someone-elses-event', start: { dateTime: '2026-12-05T09:00:00Z' } })).toBeNull();
	});
});
