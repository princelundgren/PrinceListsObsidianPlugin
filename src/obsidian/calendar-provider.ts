import type { ServerEventSummary } from '../core/calendar-diff';
import type { DesiredEvent } from '../core/calendar-items';

export const CALENDAR_PREFIX = 'princelists-';

export interface PrinceListsCalendar {
	url: string;
	id: string;
	displayName: string;
}

export type CalendarErrorKind =
	| 'unauthorized'
	| 'calendar-missing'
	| 'event-refused'
	| 'rate-limited'
	| 'host-declined'
	| 'transient';

export class CalendarRequestError extends Error {
	constructor(
		readonly kind: CalendarErrorKind,
		message: string,
		readonly retryAfterMs?: number,
	) {
		super(message);
		this.name = 'CalendarRequestError';
	}
}

export interface UpdateEventOptions {
	forceDefaultHour?: boolean;
}

export interface CalendarProvider {
	discover(): Promise<void>;
	listPrinceListsCalendars(): Promise<PrinceListsCalendar[]>;
	createCalendar(displayName: string): Promise<PrinceListsCalendar>;
	deleteCalendar(url: string): Promise<void>;
	calendarExists(url: string): Promise<boolean>;
	listEvents(calendarUrl: string): Promise<ServerEventSummary[]>;
	createEvent(calendarUrl: string, event: DesiredEvent): Promise<void>;
	updateEvent(calendarUrl: string, event: DesiredEvent, options?: UpdateEventOptions): Promise<void>;
	deleteEvent(calendarUrl: string, id: string): Promise<void>;
}

/** Extracts the `princelists-<random>` path segment from a calendar URL, or null when absent. */
export function extractCalendarId(url: string): string | null {
	try {
		const segments = new URL(url).pathname.split('/').filter((segment) => segment.length > 0);
		const last = segments[segments.length - 1];
		if (!last || !last.startsWith(CALENDAR_PREFIX) || last.length <= CALENDAR_PREFIX.length) {
			return null;
		}
		return last;
	} catch {
		return null;
	}
}

/** Ensures a collection URL ends with a single trailing slash. */
export function ensureTrailingSlash(url: string): string {
	return url.endsWith('/') ? url : `${url}/`;
}
