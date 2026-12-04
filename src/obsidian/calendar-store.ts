import type { App } from 'obsidian';
import type { CalendarRecord } from '../core/calendar-diff';

export type CalendarProviderPreset = 'icloud' | 'fastmail' | 'nextcloud' | 'custom';

export const PROVIDER_PRESET_URLS: Partial<Record<CalendarProviderPreset, string>> = {
	icloud: 'https://caldav.icloud.com/',
	fastmail: 'https://caldav.fastmail.com/',
};

const KEY = {
	enabled: 'princelists-calendar-enabled',
	provider: 'princelists-calendar-provider',
	serverUrl: 'princelists-calendar-server-url',
	username: 'princelists-calendar-username',
	passwordSecretKey: 'princelists-calendar-password-secret',
	allowedHosts: 'princelists-calendar-allowed-hosts',
	calendarUrl: 'princelists-calendar-url',
	calendarId: 'princelists-calendar-id',
	calendarName: 'princelists-calendar-name',
	record: 'princelists-calendar-record',
} as const;

const VALID_PROVIDERS: readonly CalendarProviderPreset[] = ['icloud', 'fastmail', 'nextcloud', 'custom'];

export function isCalendarEnabled(app: App): boolean {
	return app.loadLocalStorage(KEY.enabled) === true;
}

export function setCalendarEnabled(app: App, enabled: boolean): void {
	app.saveLocalStorage(KEY.enabled, enabled);
}

/**
 * Returns the stored provider preset, defaulting to `'icloud'` for a fresh setup
 * or `'custom'` when a server URL was previously stored with no provider.
 */
export function getCalendarProvider(app: App): CalendarProviderPreset {
	const raw: unknown = app.loadLocalStorage(KEY.provider);
	if (typeof raw === 'string' && (VALID_PROVIDERS as readonly string[]).includes(raw)) {
		return raw as CalendarProviderPreset;
	}
	return getCalendarServerUrl(app) !== '' ? 'custom' : 'icloud';
}

export function setCalendarProvider(app: App, provider: CalendarProviderPreset): void {
	app.saveLocalStorage(KEY.provider, provider);
	const presetUrl = PROVIDER_PRESET_URLS[provider];
	if (presetUrl) {
		app.saveLocalStorage(KEY.serverUrl, presetUrl);
	} else {
		const current = getCalendarServerUrl(app);
		if (Object.values(PROVIDER_PRESET_URLS).includes(current)) {
			app.saveLocalStorage(KEY.serverUrl, '');
		}
	}
}

export function getCalendarServerUrl(app: App): string {
	const raw: unknown = app.loadLocalStorage(KEY.serverUrl);
	return typeof raw === 'string' ? raw : '';
}

export function setCalendarServerUrl(app: App, url: string): void {
	app.saveLocalStorage(KEY.serverUrl, url.trim());
}

/** The CalDAV server URL for the active provider preset (preset URL for iCloud/Fastmail, else stored URL). */
export function effectiveServerUrl(app: App): string {
	const preset = PROVIDER_PRESET_URLS[getCalendarProvider(app)];
	return preset ?? getCalendarServerUrl(app);
}

export function getCalendarUsername(app: App): string {
	const raw: unknown = app.loadLocalStorage(KEY.username);
	return typeof raw === 'string' ? raw : '';
}

export function setCalendarUsername(app: App, username: string): void {
	app.saveLocalStorage(KEY.username, username.trim());
}

export function secretIdForProvider(provider: CalendarProviderPreset): string {
	return `princelists-caldav-${provider}`;
}

export function getCalendarPasswordKey(app: App): string {
	const raw: unknown = app.loadLocalStorage(KEY.passwordSecretKey);
	return typeof raw === 'string' && raw !== '' ? raw : secretIdForProvider(getCalendarProvider(app));
}

export function setCalendarPasswordKey(app: App, key: string): void {
	app.saveLocalStorage(KEY.passwordSecretKey, key);
}

export function getCalendarPassword(app: App): string {
	const providerKey = secretIdForProvider(getCalendarProvider(app));
	const byProvider = app.secretStorage.getSecret(providerKey);
	if (byProvider) return byProvider;
	const legacy: unknown = app.loadLocalStorage(KEY.passwordSecretKey);
	if (typeof legacy === 'string' && legacy && !legacy.startsWith('princelists-caldav-')) {
		return app.secretStorage.getSecret(legacy) ?? '';
	}
	return '';
}

export function hasCalendarPassword(app: App): boolean {
	return getCalendarPassword(app) !== '';
}

export function setCalendarPassword(app: App, password: string): void {
	const id = secretIdForProvider(getCalendarProvider(app));
	app.secretStorage.setSecret(id, password);
	app.saveLocalStorage(KEY.passwordSecretKey, id);
}

export function clearCalendarPassword(app: App): void {
	const id = secretIdForProvider(getCalendarProvider(app));
	app.secretStorage.setSecret(id, '');
}

export function getAllowedHosts(app: App): Set<string> {
	const raw: unknown = app.loadLocalStorage(KEY.allowedHosts);
	if (!Array.isArray(raw)) return new Set();
	return new Set(raw.filter((item): item is string => typeof item === 'string'));
}

export function setAllowedHosts(app: App, hosts: Iterable<string>): void {
	app.saveLocalStorage(KEY.allowedHosts, [...new Set(hosts)]);
}

export interface ChosenCalendar {
	url: string;
	id: string;
	name: string;
}

export function getChosenCalendar(app: App): ChosenCalendar | null {
	const url: unknown = app.loadLocalStorage(KEY.calendarUrl);
	const id: unknown = app.loadLocalStorage(KEY.calendarId);
	const name: unknown = app.loadLocalStorage(KEY.calendarName);
	if (typeof url !== 'string' || !url || typeof id !== 'string' || !id) return null;
	return { url, id, name: typeof name === 'string' ? name : id };
}

export function setChosenCalendar(app: App, calendar: ChosenCalendar | null): void {
	if (!calendar) {
		app.saveLocalStorage(KEY.calendarUrl, null);
		app.saveLocalStorage(KEY.calendarId, null);
		app.saveLocalStorage(KEY.calendarName, null);
		return;
	}
	app.saveLocalStorage(KEY.calendarUrl, calendar.url);
	app.saveLocalStorage(KEY.calendarId, calendar.id);
	app.saveLocalStorage(KEY.calendarName, calendar.name);
}

export function loadCalendarRecord(app: App): CalendarRecord | null {
	const raw: unknown = app.loadLocalStorage(KEY.record);
	if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) {
		return null;
	}
	return raw as CalendarRecord;
}

/** Saves the write-ahead record to local storage; returns false if storage throws (e.g. quota exceeded). */
export function saveCalendarRecord(app: App, record: CalendarRecord | null): boolean {
	try {
		app.saveLocalStorage(KEY.record, record);
		return true;
	} catch {
		return false;
	}
}
