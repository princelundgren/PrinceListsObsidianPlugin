import ICAL from 'ical.js';
import type { ServerEventSummary } from './calendar-diff';
import type { DesiredEvent } from './calendar-items';

export const ALARM_UID = 'pl1-alarm';

const PRODID = '-//PrinceLists//Calendar Reminders//EN';
const EVENT_DURATION_MINUTES = 15;

// ical.js prepends a 1-octet space to continuation lines after measuring foldLength,
// so 74 keeps every folded line within RFC 5545's 75-octet limit.
ICAL.foldLength = 74;

export interface MergeEventOptions {
	forceDefaultHour?: boolean;
	now?: Date;
}

/** Builds a new RFC 5545 VCALENDAR with one floating-time VEVENT and one `pl1-alarm` VALARM. */
export function buildEventIcs(event: DesiredEvent, now: Date = new Date()): string {
	const vcalendar = new ICAL.Component(['vcalendar', [], []]);
	vcalendar.updatePropertyWithValue('prodid', PRODID);
	vcalendar.updatePropertyWithValue('version', '2.0');

	const vevent = new ICAL.Component('vevent');
	vevent.updatePropertyWithValue('uid', event.id);
	vevent.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(now, true));
	vevent.updatePropertyWithValue('dtstart', floatingTime(event.day, event.time));
	vevent.updatePropertyWithValue('duration', ICAL.Duration.fromData({ minutes: EVENT_DURATION_MINUTES }));
	vevent.updatePropertyWithValue('transp', 'TRANSPARENT');
	vevent.updatePropertyWithValue('summary', event.summary);
	vevent.updatePropertyWithValue('description', event.description);
	vevent.addSubcomponent(buildAlarm(event.summary));

	vcalendar.addSubcomponent(vevent);
	return vcalendar.toString();
}

/** Parses an iCalendar string into the fields PrinceLists compares, or null when unreadable. */
export function parseEventIcs(ics: string): ServerEventSummary | null {
	const parsed = parseVevent(ics);
	if (!parsed) return null;
	const { vevent } = parsed;
	const id = stringProp(vevent, 'uid');
	const dtstart = timeProp(vevent, 'dtstart');
	if (!id || !dtstart) return null;

	const { day, time } = readDayTime(dtstart);
	if (dtstart.isDate) {
		// All-day events have no timed alert; flag hasAlarm=false so diffServerEvents restores them.
		return {
			id,
			summary: stringProp(vevent, 'summary'),
			day,
			time,
			description: stringProp(vevent, 'description'),
			triggerSeconds: null,
			hasAlarm: false,
		};
	}
	const alarm = findAlarm(vevent);
	return {
		id,
		summary: stringProp(vevent, 'summary'),
		day,
		time,
		description: stringProp(vevent, 'description'),
		triggerSeconds: alarm ? readTriggerSeconds(alarm) : null,
		hasAlarm: alarm !== null,
	};
}

/**
 * Merges `desired`'s PrinceLists-owned fields into `existingIcs`, preserving third-party properties
 * and user alarms. Returns `{ ics: existingIcs, changed: false }` when nothing PrinceLists owns differs.
 */
export function mergeEventIcs(
	existingIcs: string,
	desired: DesiredEvent,
	options?: MergeEventOptions,
): { ics: string; changed: boolean } {
	const parsed = parseVevent(existingIcs);
	if (!parsed) return { ics: buildEventIcs(desired, options?.now), changed: true };

	const { vcalendar, vevent } = parsed;
	const forceDefaultHour = options?.forceDefaultHour ?? false;
	let changed = false;
	let startChanged = false;
	let triggerChanged = false;

	const existingStart = timeProp(vevent, 'dtstart');
	if (needsStartUpdate(existingStart, desired, forceDefaultHour)) {
		vevent.removeAllProperties('dtstart');
		vevent.updatePropertyWithValue('dtstart', floatingTime(desired.day, desired.time));
		if (vevent.getFirstProperty('dtend') || !vevent.getFirstProperty('duration')) {
			vevent.removeAllProperties('dtend');
			vevent.updatePropertyWithValue('duration', ICAL.Duration.fromData({ minutes: EVENT_DURATION_MINUTES }));
		}
		startChanged = true;
		changed = true;
	}

	if (stringProp(vevent, 'summary') !== desired.summary) {
		vevent.updatePropertyWithValue('summary', desired.summary);
		changed = true;
	}

	if (stringProp(vevent, 'description') !== desired.description) {
		vevent.updatePropertyWithValue('description', desired.description);
		changed = true;
	}

	const alarm = findAlarm(vevent);
	if (!alarm) {
		vevent.addSubcomponent(buildAlarm(desired.summary));
		triggerChanged = true;
		changed = true;
	} else {
		if (readTriggerSeconds(alarm) !== 0) {
			alarm.removeAllProperties('trigger');
			alarm.updatePropertyWithValue('trigger', ICAL.Duration.fromSeconds(0));
			triggerChanged = true;
			changed = true;
		}
		if (stringProp(alarm, 'action').toUpperCase() !== 'DISPLAY') {
			alarm.updatePropertyWithValue('action', 'DISPLAY');
			changed = true;
		}
		if (stringProp(alarm, 'description') !== desired.summary) {
			alarm.updatePropertyWithValue('description', desired.summary);
			changed = true;
		}
		if (startChanged || triggerChanged) {
			alarm.removeAllProperties('acknowledged');
		}
	}

	if (startChanged || triggerChanged) {
		removeSnoozeAlarms(vevent);
	}

	if (!changed) return { ics: existingIcs, changed: false };
	vevent.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(options?.now ?? new Date(), true));
	return { ics: vcalendar.toString(), changed: true };
}

function buildAlarm(summary: string): ICAL.Component {
	const alarm = new ICAL.Component('valarm');
	alarm.updatePropertyWithValue('action', 'DISPLAY');
	alarm.updatePropertyWithValue('trigger', ICAL.Duration.fromSeconds(0));
	alarm.updatePropertyWithValue('description', summary);
	alarm.updatePropertyWithValue('uid', ALARM_UID);
	return alarm;
}

function floatingTime(day: string, time: string): ICAL.Time {
	const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
	const [hour = 0, minute = 0] = time.split(':').map(Number);
	return new ICAL.Time(
		{ year, month, day: date, hour, minute, second: 0, isDate: false },
		ICAL.Timezone.localTimezone,
	);
}

function parseVevent(ics: string): { vcalendar: ICAL.Component; vevent: ICAL.Component } | null {
	try {
		const raw: unknown = ICAL.parse(ics);
		if (!Array.isArray(raw)) return null;
		const vcalendar = new ICAL.Component(raw);
		const vevent = vcalendar.getFirstSubcomponent('vevent');
		return vevent ? { vcalendar, vevent } : null;
	} catch {
		return null;
	}
}

function stringProp(component: ICAL.Component, name: string): string {
	const value = component.getFirstPropertyValue(name);
	return typeof value === 'string' ? value : '';
}

function timeProp(component: ICAL.Component, name: string): ICAL.Time | null {
	const value = component.getFirstPropertyValue(name);
	return value instanceof ICAL.Time ? value : null;
}

function readDayTime(time: ICAL.Time): { day: string; time: string } {
	const pad = (n: number) => String(n).padStart(2, '0');
	const year = String(time.year).padStart(4, '0');
	const day = `${year}-${pad(time.month)}-${pad(time.day)}`;
	const hm = time.isDate ? '00:00' : `${pad(time.hour)}:${pad(time.minute)}`;
	return { day, time: hm };
}

function needsStartUpdate(existing: ICAL.Time | null, desired: DesiredEvent, forceDefaultHour: boolean): boolean {
	if (!existing || existing.isDate) return true;
	const { day, time } = readDayTime(existing);
	if (day !== desired.day) return true;
	if (desired.atDefaultHour && !forceDefaultHour) return false;
	return time !== desired.time;
}

function findAlarm(vevent: ICAL.Component): ICAL.Component | null {
	for (const alarm of vevent.getAllSubcomponents('valarm')) {
		if (stringProp(alarm, 'uid') === ALARM_UID) return alarm;
	}
	return null;
}

function readTriggerSeconds(alarm: ICAL.Component): number | null {
	const value = alarm.getFirstPropertyValue('trigger');
	return value instanceof ICAL.Duration ? value.toSeconds() : null;
}

function removeSnoozeAlarms(vevent: ICAL.Component): void {
	for (const alarm of vevent.getAllSubcomponents('valarm')) {
		const related = alarm.getAllProperties('related-to');
		if (related.some((prop) => prop.getFirstValue() === ALARM_UID)) {
			vevent.removeSubcomponent(alarm);
		}
	}
}
