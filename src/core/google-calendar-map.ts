import type { ServerEventSummary } from './calendar-diff';
import type { DesiredEvent } from './calendar-items';

const EVENT_DURATION_MINUTES = 15;
const MAX_REMINDER_OVERRIDES = 5;
const MINUTES_PER_DAY = 24 * 60;

const PL_ID_PATTERN = /^pl1-([0-9a-f]{64})$/;
const GOOGLE_ID_PATTERN = /^pl1([0-9a-f]{64})$/;
const CALENDAR_MARKER_PATTERN = /(?:^|[^a-zA-Z0-9-])(princelists-[0-9a-f]{16})(?:$|[^a-zA-Z0-9-])/;
const LOCAL_DATE_TIME_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/;
const LOCAL_DATE_PATTERN = /^(\d{4}-\d{2}-\d{2})$/;

export interface GoogleReminderOverride {
	method: string;
	minutes: number;
}

export interface GoogleEventDateTime {
	dateTime?: string;
	date?: string;
	timeZone?: string;
}

export interface GoogleEventReminders {
	useDefault: boolean;
	overrides?: GoogleReminderOverride[];
}

export interface GoogleEventExtendedProperties {
	private?: Record<string, string>;
	shared?: Record<string, string>;
}

export interface GoogleEventResource {
	id?: string;
	etag?: string;
	status?: string;
	summary?: string;
	description?: string;
	start?: GoogleEventDateTime;
	end?: GoogleEventDateTime;
	transparency?: string;
	reminders?: GoogleEventReminders;
	extendedProperties?: GoogleEventExtendedProperties;
	[key: string]: unknown;
}

export interface GoogleEventBody extends GoogleEventResource {
	id: string;
	summary: string;
	description: string;
	start: { dateTime: string; timeZone: string };
	end: { dateTime: string; timeZone: string };
	transparency: 'transparent';
	reminders: { useDefault: false; overrides: GoogleReminderOverride[] };
	extendedProperties: {
		private: Record<string, string>;
		shared?: Record<string, string>;
	};
}

export interface MergeGoogleEventOptions {
	forceDefaultHour?: boolean;
}

/** Converts a canonical `pl1-<64 hex>` ID into Google Calendar's base32hex `pl1<64 hex>` ID. */
export function toGoogleEventId(plId: string): string {
	const match = PL_ID_PATTERN.exec(plId);
	if (!match) throw new Error(`Invalid PrinceLists event ID: ${plId}`);
	return `pl1${match[1]}`;
}

/** Maps a Google Calendar event ID (or `extendedProperties.private.princeListsId`) back to `pl1-<64 hex>`. */
export function fromGoogleEventId(googleId: string | undefined, extendedId?: string): string | null {
	if (extendedId && PL_ID_PATTERN.test(extendedId)) return extendedId;
	if (!googleId) return null;
	const match = GOOGLE_ID_PATTERN.exec(googleId);
	return match ? `pl1-${match[1]}` : null;
}

/** Extracts the strict `princelists-<16 lowercase hex>` marker from a calendar description. */
export function extractGoogleCalendarMarker(description: string | undefined | null): string | null {
	if (!description) return null;
	const match = CALENDAR_MARKER_PATTERN.exec(description);
	return match?.[1] ?? null;
}

/** Pure calendar-date arithmetic adding `minutes` to a local `YYYY-MM-DD` / `HH:mm` pair. */
export function addMinutesToLocalDateTime(
	day: string,
	time: string,
	minutes: number,
): { day: string; time: string } {
	const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
	const [hour = 0, minute = 0] = time.split(':').map(Number);

	const totalMinutes = hour * 60 + minute + minutes;
	const dayDelta = Math.floor(totalMinutes / MINUTES_PER_DAY);
	const wrappedMinutes = ((totalMinutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
	const endHour = Math.floor(wrappedMinutes / 60);
	const endMinute = wrappedMinutes % 60;

	let endDay = day;
	if (dayDelta !== 0) {
		const shifted = new Date(Date.UTC(year, month - 1, date + dayDelta));
		endDay = `${String(shifted.getUTCFullYear()).padStart(4, '0')}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
	}
	return { day: endDay, time: `${pad2(endHour)}:${pad2(endMinute)}` };
}

/** Builds a new Google Calendar API v3 event body for `desired`. */
export function toGoogleEventBody(desired: DesiredEvent, timeZone: string): GoogleEventBody {
	const end = addMinutesToLocalDateTime(desired.day, desired.time, EVENT_DURATION_MINUTES);
	return {
		id: toGoogleEventId(desired.id),
		summary: desired.summary,
		description: desired.description,
		start: { dateTime: `${desired.day}T${desired.time}:00`, timeZone },
		end: { dateTime: `${end.day}T${end.time}:00`, timeZone },
		transparency: 'transparent',
		reminders: {
			useDefault: false,
			overrides: [{ method: 'popup', minutes: 0 }],
		},
		extendedProperties: {
			private: { princeListsId: desired.id },
		},
	};
}

/**
 * Merges PrinceLists-owned fields into an existing Google Calendar event resource, preserving
 * user-owned fields and up to 4 extra reminder overrides. Revives `status === 'cancelled'` tombstones.
 */
export function mergeGoogleEvent(
	existing: GoogleEventResource,
	desired: DesiredEvent,
	timeZone: string,
	options?: MergeGoogleEventOptions,
): { changed: boolean; body: GoogleEventBody } {
	const forceDefaultHour = options?.forceDefaultHour ?? false;
	const isCancelled = existing.status === 'cancelled';
	let changed = isCancelled;

	const body: Record<string, unknown> = { ...existing };
	body.id = toGoogleEventId(desired.id);
	if (isCancelled) body.status = 'confirmed';

	if (existing.summary !== desired.summary) {
		changed = true;
	}
	body.summary = desired.summary;

	if ((existing.description ?? '') !== desired.description) {
		changed = true;
	}
	body.description = desired.description;

	if (existing.transparency !== 'transparent') {
		changed = true;
	}
	body.transparency = 'transparent';

	const startEnd = mergeStartEnd(existing, desired, timeZone, forceDefaultHour, isCancelled);
	if (startEnd.changed) changed = true;
	body.start = startEnd.start;
	body.end = startEnd.end;

	const reminders = mergeReminders(existing.reminders);
	if (reminders.changed) changed = true;
	body.reminders = reminders.reminders;

	const existingPrivate = existing.extendedProperties?.private ?? {};
	if (existingPrivate.princeListsId !== desired.id) {
		changed = true;
	}
	body.extendedProperties = {
		...existing.extendedProperties,
		private: { ...existingPrivate, princeListsId: desired.id },
	};

	return { changed, body: body as GoogleEventBody };
}

/** Maps a Google Calendar API v3 event JSON object into `ServerEventSummary`, or null if unrelated. */
export function toServerEventSummary(rawEvent: GoogleEventResource): ServerEventSummary | null {
	if (rawEvent.status === 'cancelled') return null;
	const id = fromGoogleEventId(rawEvent.id, rawEvent.extendedProperties?.private?.princeListsId);
	if (!id) return null;

	const startDateTime = rawEvent.start?.dateTime;
	if (typeof startDateTime === 'string') {
		const match = LOCAL_DATE_TIME_PATTERN.exec(startDateTime);
		if (!match) return null;
		const alarm = summarizeReminders(rawEvent.reminders);
		return {
			id,
			summary: rawEvent.summary ?? '',
			day: match[1] ?? '',
			time: match[2] ?? '',
			description: rawEvent.description ?? '',
			hasAlarm: alarm.hasAlarm,
			triggerSeconds: alarm.triggerSeconds,
		};
	}

	const startDate = rawEvent.start?.date;
	if (typeof startDate === 'string' && LOCAL_DATE_PATTERN.test(startDate)) {
		// All-day events have no timed alert; flag hasAlarm=false so diffServerEvents restores them.
		return {
			id,
			summary: rawEvent.summary ?? '',
			day: startDate,
			time: '',
			description: rawEvent.description ?? '',
			hasAlarm: false,
			triggerSeconds: null,
		};
	}

	return null;
}

function mergeStartEnd(
	existing: GoogleEventResource,
	desired: DesiredEvent,
	timeZone: string,
	forceDefaultHour: boolean,
	isCancelled: boolean,
): {
	changed: boolean;
	start: { dateTime: string; timeZone: string };
	end: { dateTime: string; timeZone: string };
} {
	const existingStartDt = existing.start?.dateTime;
	const existingEndDt = existing.end?.dateTime;
	if (!isCancelled && typeof existingStartDt === 'string' && typeof existingEndDt === 'string') {
		const match = LOCAL_DATE_TIME_PATTERN.exec(existingStartDt);
		if (match) {
			const existingDay = match[1];
			const existingTime = match[2];
			const sameDay = existingDay === desired.day;
			const keepUserTime = sameDay && desired.atDefaultHour && !forceDefaultHour;
			const exactMatch = sameDay && existingTime === desired.time;
			if (keepUserTime || exactMatch) {
				return {
					changed: false,
					start: { dateTime: existingStartDt, timeZone: existing.start?.timeZone ?? timeZone },
					end: { dateTime: existingEndDt, timeZone: existing.end?.timeZone ?? timeZone },
				};
			}
		}
	}

	const end = addMinutesToLocalDateTime(desired.day, desired.time, EVENT_DURATION_MINUTES);
	return {
		changed: true,
		start: { dateTime: `${desired.day}T${desired.time}:00`, timeZone },
		end: { dateTime: `${end.day}T${end.time}:00`, timeZone },
	};
}

function mergeReminders(existing: GoogleEventReminders | undefined): {
	changed: boolean;
	reminders: { useDefault: false; overrides: GoogleReminderOverride[] };
} {
	const rawOverrides = existing?.useDefault === false && Array.isArray(existing.overrides)
		? existing.overrides
		: [];

	const seen = new Set<string>(['popup:0']);
	const merged: GoogleReminderOverride[] = [{ method: 'popup', minutes: 0 }];
	for (const override of rawOverrides) {
		if (merged.length >= MAX_REMINDER_OVERRIDES) break;
		if (typeof override.method !== 'string' || !Number.isFinite(override.minutes)) continue;
		const key = `${override.method}:${override.minutes}`;
		if (seen.has(key)) continue;
		seen.add(key);
		merged.push({ method: override.method, minutes: override.minutes });
	}

	const hadPopupZero = rawOverrides.some((o) => o.method === 'popup' && o.minutes === 0);
	const unchanged = existing?.useDefault === false
		&& hadPopupZero
		&& rawOverrides.length <= MAX_REMINDER_OVERRIDES
		&& rawOverrides.length === merged.length;

	return {
		changed: !unchanged,
		reminders: { useDefault: false, overrides: merged },
	};
}

function summarizeReminders(reminders: GoogleEventReminders | undefined): {
	hasAlarm: boolean;
	triggerSeconds: number | null;
} {
	if (reminders?.useDefault !== false || !Array.isArray(reminders.overrides)) {
		return { hasAlarm: false, triggerSeconds: null };
	}
	if (reminders.overrides.some((o) => o.method === 'popup' && o.minutes === 0)) {
		return { hasAlarm: true, triggerSeconds: 0 };
	}
	const popup = reminders.overrides.find((o) => o.method === 'popup' && Number.isFinite(o.minutes));
	if (!popup) return { hasAlarm: false, triggerSeconds: null };
	return { hasAlarm: true, triggerSeconds: popup.minutes === 0 ? 0 : -popup.minutes * 60 };
}

function pad2(n: number): string {
	return String(n).padStart(2, '0');
}
