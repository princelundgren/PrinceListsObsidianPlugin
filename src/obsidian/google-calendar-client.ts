import type { ServerEventSummary } from '../core/calendar-diff';
import type { DesiredEvent } from '../core/calendar-items';
import {
	extractGoogleCalendarMarker,
	mergeGoogleEvent,
	toGoogleEventBody,
	toGoogleEventId,
	toServerEventSummary,
	type GoogleEventResource,
} from '../core/google-calendar-map';
import { createRequestUrlFetch } from './caldav-fetch';
import {
	CALENDAR_PREFIX,
	CalendarRequestError,
	type CalendarProvider,
	type PrinceListsCalendar,
	type UpdateEventOptions,
} from './calendar-provider';
import type { GoogleTokenManager } from './google-auth';
import {
	GOOGLE_CALENDAR_API_BASE,
	buildGoogleCalendarUrl,
	defaultRandomBytes,
	mapGoogleError,
	parseGoogleCalendarUrl,
	randomHex,
	requireJsonObject,
} from './google-calendar-http';

const MAX_UPDATE_RETRIES = 3;

export interface GoogleCalendarProviderOptions {
	tokenManager: GoogleTokenManager;
	fetchFn?: typeof fetch;
	timeoutMs?: number;
	getTimeZone?: (calendarUrl: string) => string | null;
	setTimeZone?: (calendarUrl: string, timeZone: string) => void;
	defaultTimeZone?: () => string;
	randomBytes?: (length: number) => Uint8Array;
}

export class GoogleCalendarProvider implements CalendarProvider {
	private readonly tokenManager: GoogleTokenManager;
	private readonly fetchFn: typeof fetch;
	private readonly getTimeZone?: (calendarUrl: string) => string | null;
	private readonly setTimeZone?: (calendarUrl: string, timeZone: string) => void;
	private readonly defaultTimeZone: () => string;
	private readonly randomBytes: (length: number) => Uint8Array;
	private readonly cachedTimeZones = new Map<string, string>();

	constructor(options: GoogleCalendarProviderOptions) {
		this.tokenManager = options.tokenManager;
		this.fetchFn = options.fetchFn ?? createRequestUrlFetch({ timeoutMs: options.timeoutMs });
		this.getTimeZone = options.getTimeZone;
		this.setTimeZone = options.setTimeZone;
		this.defaultTimeZone = options.defaultTimeZone ?? (() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
		this.randomBytes = options.randomBytes ?? defaultRandomBytes;
	}

	async discover(): Promise<void> {
		await this.tokenManager.getAccessToken();
	}

	async listPrinceListsCalendars(): Promise<PrinceListsCalendar[]> {
		const calendars: PrinceListsCalendar[] = [];
		let pageToken: string | undefined;

		do {
			const params = new URLSearchParams({ showHidden: 'true' });
			if (pageToken) params.set('pageToken', pageToken);
			const res = await this.apiFetch(`${GOOGLE_CALENDAR_API_BASE}/users/me/calendarList?${params.toString()}`);
			if (!res.ok) throw await mapGoogleError(res);

			const data = await requireJsonObject(res, 'Google Calendar returned an invalid calendar list response.');
			const items = Array.isArray(data.items) ? data.items : [];
			for (const raw of items) {
				if (!raw || typeof raw !== 'object') continue;
				const item = raw as Record<string, unknown>;
				if (item.accessRole !== 'owner' || item.primary === true) continue;
				if (typeof item.id !== 'string' || !item.id) continue;
				const marker = extractGoogleCalendarMarker(typeof item.description === 'string' ? item.description : null);
				if (!marker) continue;
				const url = buildGoogleCalendarUrl(item.id);
				const displayName = typeof item.summary === 'string' && item.summary.trim() ? item.summary : marker;
				calendars.push({ url, id: marker, displayName });
			}
			pageToken = typeof data?.nextPageToken === 'string' && data.nextPageToken ? data.nextPageToken : undefined;
		} while (pageToken);

		return calendars;
	}

	async createCalendar(displayName: string): Promise<PrinceListsCalendar> {
		const marker = `${CALENDAR_PREFIX}${randomHex(8, this.randomBytes)}`;
		const timeZone = this.defaultTimeZone();
		const res = await this.apiFetch(`${GOOGLE_CALENDAR_API_BASE}/calendars`, {
			method: 'POST',
			body: JSON.stringify({
				summary: displayName,
				description: `Managed by PrinceLists (${marker})`,
				timeZone,
			}),
		});
		if (!res.ok) throw await mapGoogleError(res);

		const data = await requireJsonObject(res, 'Google Calendar returned an invalid calendar creation response.');
		if (typeof data.id !== 'string' || !data.id) {
			throw new CalendarRequestError('transient', 'Google Calendar did not return a calendar ID.');
		}
		const url = buildGoogleCalendarUrl(data.id);
		const resolvedTz = typeof data.timeZone === 'string' && data.timeZone ? data.timeZone : timeZone;
		this.rememberTimeZone(url, resolvedTz);
		const name = typeof data.summary === 'string' && data.summary.trim() ? data.summary : displayName;
		return { url, id: marker, displayName: name };
	}

	async deleteCalendar(calendarUrl: string): Promise<void> {
		const { normalizedUrl } = parseGoogleCalendarUrl(calendarUrl);
		const getRes = await this.apiFetch(normalizedUrl);
		if (getRes.status === 404 || getRes.status === 410) {
			this.cachedTimeZones.delete(normalizedUrl);
			return;
		}
		if (!getRes.ok) throw await mapGoogleError(getRes);

		const data = await requireJsonObject(getRes, 'Google Calendar returned an invalid calendar response.');
		const description = typeof data.description === 'string' ? data.description : null;
		if (extractGoogleCalendarMarker(description) === null) {
			throw new CalendarRequestError('event-refused', 'Refusing to delete a calendar not created by PrinceLists.');
		}

		const delRes = await this.apiFetch(normalizedUrl, { method: 'DELETE' });
		if (delRes.status === 200 || delRes.status === 204 || delRes.status === 404 || delRes.status === 410) {
			this.cachedTimeZones.delete(normalizedUrl);
			return;
		}
		throw await mapGoogleError(delRes);
	}

	async calendarExists(calendarUrl: string): Promise<boolean> {
		const { normalizedUrl } = parseGoogleCalendarUrl(calendarUrl);
		const res = await this.apiFetch(normalizedUrl);
		if (res.ok) {
			const data = await requireJsonObject(res, 'Google Calendar returned an invalid calendar response.');
			if (typeof data.timeZone === 'string' && data.timeZone) {
				this.rememberTimeZone(normalizedUrl, data.timeZone);
			}
			return true;
		}
		if (res.status === 404 || res.status === 410) return false;
		throw await mapGoogleError(res);
	}

	async listEvents(calendarUrl: string): Promise<ServerEventSummary[]> {
		const { normalizedUrl } = parseGoogleCalendarUrl(calendarUrl);
		const timeZone = await this.resolveTimeZone(normalizedUrl);
		const summaries: ServerEventSummary[] = [];
		let pageToken: string | undefined;

		do {
			const params = new URLSearchParams({
				singleEvents: 'false',
				showDeleted: 'false',
				timeZone,
			});
			if (pageToken) params.set('pageToken', pageToken);
			const res = await this.apiFetch(`${normalizedUrl}/events?${params.toString()}`);
			if (res.status === 404 || res.status === 410) {
				throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
			}
			if (!res.ok) throw await mapGoogleError(res);

			const data = await requireJsonObject(res, 'Google Calendar returned an invalid event list response.');
			const items = Array.isArray(data.items) ? data.items : [];
			for (const item of items) {
				if (!item || typeof item !== 'object') continue;
				const summary = toServerEventSummary(item as GoogleEventResource);
				if (summary) summaries.push(summary);
			}
			pageToken = typeof data?.nextPageToken === 'string' && data.nextPageToken ? data.nextPageToken : undefined;
		} while (pageToken);

		return summaries;
	}

	async createEvent(calendarUrl: string, event: DesiredEvent): Promise<void> {
		const { normalizedUrl } = parseGoogleCalendarUrl(calendarUrl);
		const timeZone = await this.resolveTimeZone(normalizedUrl);
		const body = toGoogleEventBody(event, timeZone);
		const res = await this.apiFetch(`${normalizedUrl}/events`, {
			method: 'POST',
			body: JSON.stringify(body),
		});
		if (res.ok) return;
		if (res.status === 409) {
			await this.updateEventInternal(normalizedUrl, event, timeZone, undefined, false);
			return;
		}
		if (res.status === 404 || res.status === 410) {
			throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
		}
		throw await mapGoogleError(res);
	}

	async updateEvent(calendarUrl: string, event: DesiredEvent, options?: UpdateEventOptions): Promise<void> {
		const { normalizedUrl } = parseGoogleCalendarUrl(calendarUrl);
		const timeZone = await this.resolveTimeZone(normalizedUrl);
		await this.updateEventInternal(normalizedUrl, event, timeZone, options, true);
	}

	async deleteEvent(calendarUrl: string, id: string): Promise<void> {
		const { normalizedUrl } = parseGoogleCalendarUrl(calendarUrl);
		const googleId = toGoogleEventId(id);
		const res = await this.apiFetch(`${normalizedUrl}/events/${encodeURIComponent(googleId)}`, {
			method: 'DELETE',
		});
		if (res.status === 200 || res.status === 204) return;
		if (res.status === 404 || res.status === 410) {
			if (!(await this.calendarExists(normalizedUrl))) {
				throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
			}
			return;
		}
		throw await mapGoogleError(res);
	}

	private async updateEventInternal(
		normalizedUrl: string,
		event: DesiredEvent,
		timeZone: string,
		options: UpdateEventOptions | undefined,
		allowCreateFallback: boolean,
	): Promise<void> {
		const googleId = toGoogleEventId(event.id);
		const eventUrl = `${normalizedUrl}/events/${encodeURIComponent(googleId)}`;
		const getUrl = `${eventUrl}?timeZone=${encodeURIComponent(timeZone)}`;

		for (let attempt = 0; attempt < MAX_UPDATE_RETRIES; attempt++) {
			const getRes = await this.apiFetch(getUrl);
			if (getRes.status === 404 || getRes.status === 410) {
				await this.handleMissingEvent(normalizedUrl, event, allowCreateFallback);
				return;
			}
			if (!getRes.ok) throw await mapGoogleError(getRes);

			const existing = await requireJsonObject(getRes, 'Google Calendar returned an empty event response.');
			const { changed, body } = mergeGoogleEvent(existing, event, timeZone, options);
			if (!changed) return;

			const headers: Record<string, string> = {};
			if (typeof existing.etag === 'string' && existing.etag) {
				headers['If-Match'] = existing.etag;
			}
			const putRes = await this.apiFetch(eventUrl, {
				method: 'PUT',
				headers,
				body: JSON.stringify(body),
			});
			if (putRes.ok) return;
			if (putRes.status === 412) continue;
			if (putRes.status === 404 || putRes.status === 410) {
				await this.handleMissingEvent(normalizedUrl, event, allowCreateFallback);
				return;
			}
			throw await mapGoogleError(putRes);
		}

		throw new CalendarRequestError('transient', 'Event changed concurrently too many times.');
	}

	private async handleMissingEvent(
		normalizedUrl: string,
		event: DesiredEvent,
		allowCreateFallback: boolean,
	): Promise<void> {
		if (!(await this.calendarExists(normalizedUrl))) {
			throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
		}
		if (allowCreateFallback) {
			await this.createEvent(normalizedUrl, event);
			return;
		}
		throw new CalendarRequestError('transient', 'Google Calendar event conflicted and then disappeared.');
	}

	private async resolveTimeZone(normalizedUrl: string): Promise<string> {
		const cached = this.cachedTimeZones.get(normalizedUrl);
		if (cached) return cached;
		const stored = this.getTimeZone?.(normalizedUrl);
		if (stored) {
			this.cachedTimeZones.set(normalizedUrl, stored);
			return stored;
		}
		const res = await this.apiFetch(normalizedUrl);
		if (res.status === 404 || res.status === 410) {
			throw new CalendarRequestError('calendar-missing', 'The calendar no longer exists.');
		}
		if (!res.ok) throw await mapGoogleError(res);

		const data = await requireJsonObject(res, 'Google Calendar returned an invalid calendar response.');
		const tz = typeof data.timeZone === 'string' && data.timeZone ? data.timeZone : this.defaultTimeZone();
		this.rememberTimeZone(normalizedUrl, tz);
		return tz;
	}

	private rememberTimeZone(normalizedUrl: string, timeZone: string): void {
		const previous = this.cachedTimeZones.get(normalizedUrl) ?? this.getTimeZone?.(normalizedUrl);
		this.cachedTimeZones.set(normalizedUrl, timeZone);
		if (previous !== timeZone) {
			this.setTimeZone?.(normalizedUrl, timeZone);
		}
	}

	private async apiFetch(
		url: string,
		init?: { method?: string; headers?: Record<string, string>; body?: string },
	): Promise<Response> {
		const send = async (token: string): Promise<Response> => {
			const headers: Record<string, string> = {
				Authorization: `Bearer ${token}`,
				Accept: 'application/json',
				...init?.headers,
			};
			if (init?.body !== undefined && !headers['Content-Type']) {
				headers['Content-Type'] = 'application/json';
			}
			try {
				return await this.fetchFn(url, {
					method: init?.method ?? 'GET',
					headers,
					body: init?.body,
				});
			} catch (err) {
				if (err instanceof CalendarRequestError) throw err;
				const message = err instanceof Error ? err.message : 'Google Calendar request failed.';
				throw new CalendarRequestError('transient', message);
			}
		};

		const token = await this.tokenManager.getAccessToken();
		const res = await send(token);
		if (res.status !== 401) return res;

		const refreshed = await this.tokenManager.getAccessToken({ forceRefresh: true });
		return send(refreshed);
	}
}
