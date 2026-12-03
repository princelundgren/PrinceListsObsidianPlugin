import { type App, type SettingDefinitionItem } from 'obsidian';

const KEY_PREFIX = 'princelists-spike-';

export const SPIKE_SETTING_KEYS = {
	server: `${KEY_PREFIX}server`,
	username: `${KEY_PREFIX}username`,
	passwordSecret: `${KEY_PREFIX}password-secret`,
	redirectUrl: `${KEY_PREFIX}redirect-url`,
} as const;

const CALENDARS_KEY = `${KEY_PREFIX}calendars`;
const ALERT_STATE_KEY = `${KEY_PREFIX}alert-state`;

export const DEFAULT_SPIKE_SERVER = 'https://caldav.icloud.com/';

const SETTING_KEY_SET: ReadonlySet<string> = new Set(Object.values(SPIKE_SETTING_KEYS));

export interface SpikeConfig {
	server: string;
	username: string;
	password: string;
	redirectUrl: string;
}

export interface AlertEventState {
	calendarUrl: string;
	eventUrls: [string, string];
	alarmUid: string;
}

export function isSpikeSettingKey(key: string): boolean {
	return SETTING_KEY_SET.has(key);
}

export function getSpikeSetting(app: App, key: string): string {
	const value: unknown = app.loadLocalStorage(key);
	if (typeof value === 'string') return value;
	if (key === SPIKE_SETTING_KEYS.server) return DEFAULT_SPIKE_SERVER;
	return '';
}

export function setSpikeSetting(app: App, key: string, value: unknown): void {
	const next = typeof value === 'string' ? value : '';
	app.saveLocalStorage(key, next || null);
}

export function getSpikeConfig(app: App): SpikeConfig {
	const server = getSpikeSetting(app, SPIKE_SETTING_KEYS.server).trim();
	const username = getSpikeSetting(app, SPIKE_SETTING_KEYS.username).trim();
	const secretKey = getSpikeSetting(app, SPIKE_SETTING_KEYS.passwordSecret).trim();
	const password = secretKey ? (app.secretStorage.getSecret(secretKey) ?? '') : '';
	const redirectUrl = getSpikeSetting(app, SPIKE_SETTING_KEYS.redirectUrl).trim();
	return { server, username, password, redirectUrl };
}

export function isAllowedServerUrl(raw: string): boolean {
	try {
		const url = new URL(raw);
		if (url.protocol === 'https:') return true;
		if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return true;
		return false;
	} catch {
		return false;
	}
}

export function getSpikeCalendars(app: App): string[] {
	const raw: unknown = app.loadLocalStorage(CALENDARS_KEY);
	if (!Array.isArray(raw)) return [];
	return raw.filter((item): item is string => typeof item === 'string');
}

export function setSpikeCalendars(app: App, urls: string[]): void {
	app.saveLocalStorage(CALENDARS_KEY, urls.length > 0 ? urls : null);
}

export function recordSpikeCalendar(app: App, url: string): void {
	const existing = getSpikeCalendars(app);
	if (!existing.includes(url)) setSpikeCalendars(app, [...existing, url]);
}

export function removeSpikeCalendar(app: App, url: string): void {
	setSpikeCalendars(app, getSpikeCalendars(app).filter((item) => item !== url));
}

export function getAlertState(app: App): AlertEventState | null {
	const raw: unknown = app.loadLocalStorage(ALERT_STATE_KEY);
	if (!raw || typeof raw !== 'object') return null;
	const candidate = raw as Partial<AlertEventState>;
	if (
		typeof candidate.calendarUrl === 'string' &&
		Array.isArray(candidate.eventUrls) &&
		candidate.eventUrls.length === 2 &&
		typeof candidate.eventUrls[0] === 'string' &&
		typeof candidate.eventUrls[1] === 'string' &&
		typeof candidate.alarmUid === 'string'
	) {
		return {
			calendarUrl: candidate.calendarUrl,
			eventUrls: [candidate.eventUrls[0], candidate.eventUrls[1]],
			alarmUid: candidate.alarmUid,
		};
	}
	return null;
}

export function setAlertState(app: App, state: AlertEventState | null): void {
	app.saveLocalStorage(ALERT_STATE_KEY, state);
}

export function spikeSettingGroup(): SettingDefinitionItem {
	return {
		type: 'group',
		heading: 'Calendar checks',
		items: [
			{
				name: 'Server',
				desc: 'CalDAV server URL (https://, or http:// for localhost and 127.0.0.1 only). Stored on this device.',
				control: {
					type: 'text',
					key: SPIKE_SETTING_KEYS.server,
					defaultValue: DEFAULT_SPIKE_SERVER,
					placeholder: DEFAULT_SPIKE_SERVER,
				},
			},
			{
				name: 'User name',
				desc: 'Account user name for the test server. Stored on this device.',
				control: {
					type: 'text',
					key: SPIKE_SETTING_KEYS.username,
					defaultValue: '',
				},
			},
			{
				name: 'App password',
				desc: 'App-specific password stored in secret storage on this device.',
				control: {
					type: 'secret',
					key: SPIKE_SETTING_KEYS.passwordSecret,
					defaultValue: '',
				},
			},
			{
				name: 'Redirect start URL',
				desc: 'Start URL for the redirect check.',
				control: {
					type: 'text',
					key: SPIKE_SETTING_KEYS.redirectUrl,
					defaultValue: '',
					placeholder: 'http://127.0.0.1:8781/',
				},
			},
		],
	};
}
