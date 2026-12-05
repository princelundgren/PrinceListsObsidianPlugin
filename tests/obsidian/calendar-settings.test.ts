// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, Plugin } from 'obsidian';
import {
	completeGoogleAuthCallback,
	disconnectGoogleAccount,
} from '../../src/obsidian/calendar-connect';
import {
	calendarSettingItems,
	getCalendarControlValue,
	isCalendarControlKey,
	runSignInFlow,
	runTestConnection,
	setCalendarControlValue,
	type CalendarSettingsState,
} from '../../src/obsidian/calendar-settings';
import {
	clearCalendarPassword,
	effectiveServerUrl,
	getCalendarPassword,
	getCalendarProvider,
	getCalendarServerUrl,
	getCalendarTimeZone,
	getChosenCalendar,
	getGoogleRefreshToken,
	hasCalendarPassword,
	isCalendarEnabled,
	setCalendarEnabled,
	setCalendarPassword,
	setCalendarProvider,
	setCalendarServerUrl,
	setCalendarTimeZone,
	setCalendarUsername,
	setChosenCalendar,
} from '../../src/obsidian/calendar-store';
import type { GoogleAuthFlow, GoogleTokenManager } from '../../src/obsidian/google-auth';
import { GOOGLE_REFRESH_TOKEN_SECRET_ID } from '../../src/obsidian/google-auth';
import type { PrinceListsCalendar } from '../../src/obsidian/calendar-provider';
import type { CalendarSyncEngine } from '../../src/obsidian/calendar-sync';
import { DEFAULT_SETTINGS, PrinceListsSettingTab } from '../../src/obsidian/settings';
import type { OverdueLook } from '../../src/obsidian/overdue-look';

const mockTurnOffChoice = vi.fn<() => Promise<'delete' | 'keep' | 'cancel'>>();
const mockChooseCalendar = vi.fn<(app: App, calendars: PrinceListsCalendar[]) => Promise<PrinceListsCalendar | null>>();
const mockShowCreated = vi.fn<(app: App, calendarName: string, providerName: string) => Promise<void>>();
const mockDiscover = vi.fn<() => Promise<void>>();
const mockListCalendars = vi.fn<() => Promise<PrinceListsCalendar[]>>();
const mockCreateCalendar = vi.fn<(name: string) => Promise<PrinceListsCalendar>>();

vi.mock('../../src/view/calendar-modals', () => ({
	askConfirmTurnOff: () => mockTurnOffChoice(),
	askChooseCalendar: (app: App, calendars: PrinceListsCalendar[]) => mockChooseCalendar(app, calendars),
	askFirstSignInDiff: vi.fn(async () => 'send'),
	showCalendarCreated: (app: App, calendarName: string, providerName: string) => mockShowCreated(app, calendarName, providerName),
}));

vi.mock('../../src/obsidian/caldav-client', () => ({
	CalDavProvider: class {
		discover = mockDiscover;
		listPrinceListsCalendars = mockListCalendars;
		createCalendar = mockCreateCalendar;
	},
}));

const superGet = vi.fn((_key: string) => 'from-data-json');
const superSet = vi.fn(async (_key: string, _value: unknown) => {});
const tabUpdate = vi.fn();

vi.mock('obsidian', () => ({
	Notice: vi.fn(),
	Platform: { isDesktop: true, isMobile: false, isPhone: false, isTablet: false },
	getLanguage: () => 'en',
	PluginSettingTab: class {
		constructor(public app: App, public plugin: Plugin) {}
		getControlValue(key: string): unknown {
			return superGet(key);
		}
		async setControlValue(key: string, value: unknown): Promise<void> {
			await superSet(key, value);
		}
		update(): void {
			tabUpdate();
		}
		display(): void {
			tabUpdate();
		}
		hide(): void {}
	},
}));

function makeApp(): App {
	const storage = new Map<string, unknown>();
	const secrets = new Map<string, string>();
	return {
		loadLocalStorage: (key: string) => storage.get(key) ?? null,
		saveLocalStorage: (key: string, data: unknown) => {
			if (data === null) storage.delete(key);
			else storage.set(key, data);
		},
		secretStorage: {
			getSecret: (id: string) => secrets.get(id) ?? null,
			setSecret: (id: string, val: string) => { secrets.set(id, val); },
			listSecrets: () => [...secrets.keys()],
		},
		vault: { getName: () => 'Demo' },
	} as unknown as App;
}

function makeEngine(turnOffResult = true): CalendarSyncEngine {
	return {
		syncAll: vi.fn(async () => {}),
		turnOff: vi.fn(async () => turnOffResult),
		sendAllAgain: vi.fn(async () => {}),
		resetHalt: vi.fn(),
		inspectFirstSignIn: vi.fn(async () => ({ ops: [], desiredByFile: new Map() })),
		applyFirstSignIn: vi.fn(async () => true),
	} as unknown as CalendarSyncEngine;
}

beforeEach(() => {
	mockTurnOffChoice.mockReset();
	mockChooseCalendar.mockReset();
	mockShowCreated.mockReset().mockResolvedValue(undefined);
	mockDiscover.mockReset().mockResolvedValue(undefined);
	mockListCalendars.mockReset().mockResolvedValue([]);
	mockCreateCalendar.mockReset();
	superGet.mockClear();
	superSet.mockClear();
	tabUpdate.mockClear();
});

describe('calendar settings presets and storage routing', () => {
	test('defaults to icloud, auto-fills preset URLs, and falls back to custom when serverUrl exists without provider', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();

		expect(getCalendarProvider(app)).toBe('icloud');
		expect(effectiveServerUrl(app)).toBe('https://caldav.icloud.com/');

		await setCalendarControlValue(app, engine, 'calendarProvider', 'fastmail', refresh);
		expect(getCalendarProvider(app)).toBe('fastmail');
		expect(effectiveServerUrl(app)).toBe('https://caldav.fastmail.com/');
		expect(getCalendarServerUrl(app)).toBe('https://caldav.fastmail.com/');

		// Switching from a preset to Nextcloud clears the stored preset URL.
		await setCalendarControlValue(app, engine, 'calendarProvider', 'nextcloud', refresh);
		expect(getCalendarServerUrl(app)).toBe('');

		// Fresh app with pre-existing serverUrl and no stored provider opens as custom.
		const legacyApp = makeApp();
		setCalendarServerUrl(legacyApp, 'https://dav.example.org/');
		expect(getCalendarProvider(legacyApp)).toBe('custom');
		expect(effectiveServerUrl(legacyApp)).toBe('https://dav.example.org/');
	});

	test('progressive disclosure shows Connect calendar when off, setup when editing, and one Connected row without calendar name', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();
		const state = { editingAccount: false };

		const visibleItems = () => calendarSettingItems(app, engine, refresh, state).filter((item) => {
			const vis = 'visible' in item ? item.visible : undefined;
			return typeof vis === 'function' ? vis() : vis !== false;
		});
		const isVisible = (name: string) => visibleItems().some((i) => 'name' in i && i.name === name);

		// While disconnected and not editing, only the Calendar sync row (Connect calendar) shows.
		expect(isVisible('Calendar sync')).toBe(true);
		expect(isVisible('Calendar service')).toBe(false);
		expect(isVisible('Server URL')).toBe(false);

		// Clicking Connect calendar enters setup; Server URL only for nextcloud/custom.
		state.editingAccount = true;
		expect(isVisible('Calendar sync')).toBe(false);
		expect(isVisible('Calendar service')).toBe(true);
		expect(isVisible('Server URL')).toBe(false);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'fastmail', refresh);
		expect(isVisible('Server URL')).toBe(false);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'nextcloud', refresh);
		expect(isVisible('Server URL')).toBe(true);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'custom', refresh);
		expect(isVisible('Server URL')).toBe(true);

		// Once connected, credentials collapse behind the connected Calendar sync row, which never shows the calendar's name.
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://cal/princelists-1/', id: 'princelists-1', name: 'PrinceLists – Demo' });
		state.editingAccount = false;
		expect(isVisible('Calendar sync')).toBe(true);
		expect(isVisible('Calendar service')).toBe(false);
		expect(isVisible('Server URL')).toBe(false);

		const connectedRow = visibleItems().find((i) => 'name' in i && i.name === 'Calendar sync');
		let renderedDesc = '';
		if (connectedRow && 'render' in connectedRow && connectedRow.render) {
			connectedRow.render({
				setDesc: (d: string) => { renderedDesc = d; },
				addButton: () => ({ setButtonText: () => ({ onClick: () => {} }) }),
			} as never, {} as never);
		}
		expect(renderedDesc).toBe('Connected to Custom CalDAV server.');
		expect(renderedDesc).not.toContain('PrinceLists – Demo');
	});

	test('routes calendar keys to local storage without touching data.json via super', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const settingChanged = vi.fn();
		const host = { settings: { ...DEFAULT_SETTINGS }, settingChanged } as unknown as Plugin & {
			settings: typeof DEFAULT_SETTINGS;
			settingChanged: typeof settingChanged;
		};
		const tab = new PrinceListsSettingTab(app, host, {} as OverdueLook, engine);

		expect(isCalendarControlKey('calendarUsername')).toBe(true);
		expect(isCalendarControlKey('defaultReminderTime')).toBe(false);

		await tab.setControlValue('calendarUsername', 'alice@example.com');
		expect(tab.getControlValue('calendarUsername')).toBe('alice@example.com');
		expect(superSet).not.toHaveBeenCalled();
		expect(settingChanged).not.toHaveBeenCalled();

		await tab.setControlValue('defaultReminderTime', '08:00');
		expect(superSet).toHaveBeenCalledWith('defaultReminderTime', '08:00');
		expect(settingChanged).toHaveBeenCalledWith('defaultReminderTime');
	});

	test('disconnect stays connected when canceled or when calendar deletion fails (edge 25)', async () => {
		const app = makeApp();
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://cal/princelists-1/', id: 'princelists-1', name: 'PrinceLists – Demo' });

		const turnOff = vi.fn(async () => false);
		const engine = { ...makeEngine(false), turnOff } as unknown as CalendarSyncEngine;
		const refresh = vi.fn();
		const state = { editingAccount: false };

		mockTurnOffChoice.mockResolvedValueOnce('cancel');
		await setCalendarControlValue(app, engine, 'calendarEnabled', false, refresh, state);
		expect(isCalendarEnabled(app)).toBe(true);
		expect(refresh).toHaveBeenCalledTimes(1);

		mockTurnOffChoice.mockResolvedValueOnce('delete');
		await setCalendarControlValue(app, engine, 'calendarEnabled', false, refresh, state);
		expect(turnOff).toHaveBeenCalledWith(true);
		expect(isCalendarEnabled(app)).toBe(true);
		expect(refresh).toHaveBeenCalledTimes(2);
	});

	test('stores separate write-only secrets per provider without manual IDs', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();

		setCalendarPassword(app, 'icloud-secret');
		expect(hasCalendarPassword(app)).toBe(true);
		expect(getCalendarPassword(app)).toBe('icloud-secret');

		await setCalendarControlValue(app, engine, 'calendarProvider', 'fastmail', refresh);
		setCalendarPassword(app, 'fastmail-secret');
		expect(getCalendarPassword(app)).toBe('fastmail-secret');

		await setCalendarControlValue(app, engine, 'calendarProvider', 'icloud', refresh);
		expect(getCalendarPassword(app)).toBe('icloud-secret');

		clearCalendarPassword(app);
		expect(hasCalendarPassword(app)).toBe(false);
	});

	test('sign-in auto-creates when 0 calendars exist (with created popup), auto-connects when 1 exists, and only picks existing when >1 exist', async () => {
		const app = makeApp();
		setCalendarUsername(app, 'alice@example.com');
		setCalendarPassword(app, 'app-secret');
		const engine = makeEngine();
		const refresh = vi.fn();

		const cal1: PrinceListsCalendar = { url: 'https://cal/princelists-1/', id: 'princelists-1', displayName: 'PrinceLists – Demo' };
		const cal2: PrinceListsCalendar = { url: 'https://cal/princelists-2/', id: 'princelists-2', displayName: 'PrinceLists – Other' };

		// 0 existing -> enables sync, creates one automatically, and shows the Calendar created popup.
		mockListCalendars.mockResolvedValueOnce([]);
		mockCreateCalendar.mockResolvedValueOnce(cal1);
		await runSignInFlow(app, engine, refresh);
		expect(isCalendarEnabled(app)).toBe(true);
		expect(mockCreateCalendar).toHaveBeenCalledTimes(1);
		expect(mockChooseCalendar).not.toHaveBeenCalled();
		expect(mockShowCreated).toHaveBeenCalledWith(app, 'PrinceLists – Demo', 'Apple iCloud Calendar');
		expect(getChosenCalendar(app)?.id).toBe('princelists-1');

		// 1 existing -> connects directly without creating another, opening picker, or showing created popup.
		mockCreateCalendar.mockClear();
		mockShowCreated.mockClear();
		mockListCalendars.mockResolvedValueOnce([cal1]);
		await runSignInFlow(app, engine, refresh);
		expect(mockCreateCalendar).not.toHaveBeenCalled();
		expect(mockChooseCalendar).not.toHaveBeenCalled();
		expect(mockShowCreated).not.toHaveBeenCalled();
		expect(getChosenCalendar(app)?.id).toBe('princelists-1');

		// >1 existing -> picks among existing only, never creates a new calendar.
		mockListCalendars.mockResolvedValueOnce([cal1, cal2]);
		mockChooseCalendar.mockResolvedValueOnce(cal2);
		await runSignInFlow(app, engine, refresh);
		expect(mockCreateCalendar).not.toHaveBeenCalled();
		expect(mockChooseCalendar).toHaveBeenCalledWith(app, [cal1, cal2]);
		expect(mockShowCreated).not.toHaveBeenCalled();
		expect(getChosenCalendar(app)?.id).toBe('princelists-2');
	});

	test('test connection verifies credentials read-only without creating a calendar or enabling sync', async () => {
		const app = makeApp();
		setCalendarUsername(app, 'alice@example.com');
		setCalendarPassword(app, 'app-secret');

		mockListCalendars.mockResolvedValueOnce([]);
		expect(await runTestConnection(app)).toBe(true);
		expect(mockDiscover).toHaveBeenCalledTimes(1);
		expect(mockCreateCalendar).not.toHaveBeenCalled();
		expect(isCalendarEnabled(app)).toBe(false);

		mockDiscover.mockRejectedValueOnce(new Error('Calendar sign-in was rejected (401).'));
		expect(await runTestConnection(app)).toBe(false);
	});

	test('draft provider state never corrupts active provider on Cancel and hides CalDAV fields for Google', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();
		setCalendarProvider(app, 'icloud');
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://cal/princelists-1/', id: 'princelists-1', name: 'PL' });

		const state: CalendarSettingsState = { editingAccount: true, selectedProvider: 'icloud' };
		const visibleNames = () => calendarSettingItems(app, engine, refresh, state)
			.filter((item) => {
				const vis = 'visible' in item ? item.visible : undefined;
				return typeof vis === 'function' ? vis() : vis !== false;
			})
			.map((item) => ('name' in item ? item.name : ''));

		// Switching to Google in draft mode does not persist to localStorage.
		await setCalendarControlValue(app, engine, 'calendarProvider', 'google', refresh, state);
		expect(getCalendarProvider(app)).toBe('icloud');
		expect(getCalendarControlValue(app, 'calendarProvider', state)).toBe('google');
		expect(visibleNames()).toContain('Calendar service');
		expect(visibleNames()).not.toContain('Server URL');
		expect(visibleNames()).not.toContain('Apple Account email');
		expect(visibleNames()).not.toContain('App password');

		// Render footer row to verify Test/Save are hidden and Sign in with Google is shown.
		const footer = calendarSettingItems(app, engine, refresh, state).find((i) => 'name' in i && i.name === '');
		const buttons: { text: string; hidden: boolean; onClick?: () => void }[] = [];
		if (footer && 'render' in footer && footer.render) {
			footer.render({
				addButton: (cb: (btn: unknown) => void) => {
					const entry: { text: string; hidden: boolean; onClick?: () => void } = { text: '', hidden: false };
					const buttonEl = {
						get hidden() { return entry.hidden; },
						set hidden(v: boolean) { entry.hidden = v; },
					};
					const btn = {
						buttonEl,
						setButtonText: (t: string) => { entry.text = t; return btn; },
						setCta: () => btn,
						onClick: (fn: () => void) => { entry.onClick = fn; return btn; },
					};
					cb(btn);
					buttons.push(entry);
				},
			} as never, {} as never);
		}
		expect(buttons.find((b) => b.text === 'Test')?.hidden).toBe(true);
		expect(buttons.find((b) => b.text === 'Save')?.hidden).toBe(true);
		expect(buttons.find((b) => b.text === 'Sign in with Google')?.hidden).toBe(false);

		// Clicking Cancel leaves the persisted iCloud provider untouched.
		buttons.find((b) => b.text === 'Cancel')?.onClick?.();
		expect(state.editingAccount).toBe(false);
		expect(state.selectedProvider).toBeUndefined();
		expect(getCalendarProvider(app)).toBe('icloud');
	});

	test('saving a non-Google provider clears Google token manager, refresh token, and timezone', async () => {
		const app = makeApp();
		setCalendarProvider(app, 'google');
		app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'google-rt');
		setCalendarTimeZone(app, 'Europe/Stockholm');
		setCalendarUsername(app, 'alice@example.com');
		setCalendarPassword(app, 'icloud-pass', 'icloud');

		const engine = makeEngine();
		const refresh = vi.fn();
		const clearTokens = vi.fn();
		const state: CalendarSettingsState = { editingAccount: true, selectedProvider: 'icloud' };
		const cal1: PrinceListsCalendar = { url: 'https://cal/princelists-1/', id: 'princelists-1', displayName: 'PL' };
		mockListCalendars.mockResolvedValueOnce([cal1]);

		await runSignInFlow(app, engine, refresh, state, { startSignIn: vi.fn(async () => {}), clearTokens });

		expect(getCalendarProvider(app)).toBe('icloud');
		expect(clearTokens).toHaveBeenCalledTimes(1);
		expect(getGoogleRefreshToken(app)).toBeNull();
		expect(getCalendarTimeZone(app)).toBeNull();
	});

	test('completeGoogleAuthCallback finishes sign-in even when Settings is closed', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const onConnected = vi.fn();
		const tokenManager = { clear: vi.fn() } as unknown as GoogleTokenManager;
		const authFlow = {
			handleCallback: vi.fn(async () => {
				app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-live');
				return { ok: true as const };
			}),
		} as unknown as GoogleAuthFlow;
		const googleProvider = {
			discover: vi.fn(async () => {}),
			listPrinceListsCalendars: vi.fn(async () => [
				{ url: 'https://www.googleapis.com/calendar/v3/calendars/cal1', id: 'princelists-0123456789abcdef', displayName: 'PrinceLists – Demo' },
			]),
			createCalendar: vi.fn(),
			deleteCalendar: vi.fn(),
			calendarExists: vi.fn(),
			listEvents: vi.fn(async () => []),
			createEvent: vi.fn(),
			updateEvent: vi.fn(),
			deleteEvent: vi.fn(),
		};

		const ok = await completeGoogleAuthCallback({
			app,
			syncEngine: engine,
			authFlow,
			tokenManager,
			params: { code: 'abc', state: 'xyz' },
			providerFactory: () => googleProvider,
			onConnected,
		});

		expect(ok).toBe(true);
		expect(getCalendarProvider(app)).toBe('google');
		expect(isCalendarEnabled(app)).toBe(true);
		expect(getChosenCalendar(app)?.id).toBe('princelists-0123456789abcdef');
		expect(onConnected).toHaveBeenCalledTimes(1);
	});

	test('disconnectGoogleAccount keeps remote grant on Keep and revokes (with notice on failure) on Delete', async () => {
		const app = makeApp();
		app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-1');
		setCalendarTimeZone(app, 'Europe/Stockholm');
		const clear = vi.fn();
		const tokenManager = { clear } as unknown as GoogleTokenManager;
		const revokeFn = vi.fn(async () => false);
		const notices: string[] = [];

		// Keep: clears local state only, never revokes.
		await disconnectGoogleAccount({
			app,
			tokenManager,
			deleteCalendar: false,
			revokeFn,
			notify: (m) => notices.push(m),
		});
		expect(revokeFn).not.toHaveBeenCalled();
		expect(clear).toHaveBeenCalledTimes(1);
		expect(getGoogleRefreshToken(app)).toBeNull();
		expect(getCalendarTimeZone(app)).toBeNull();
		expect(notices).toEqual([]);

		// Delete with revoke failure: still clears local state and surfaces notice.
		app.secretStorage.setSecret(GOOGLE_REFRESH_TOKEN_SECRET_ID, 'rt-2');
		setCalendarTimeZone(app, 'Europe/Stockholm');
		await disconnectGoogleAccount({
			app,
			tokenManager,
			deleteCalendar: true,
			revokeFn,
			notify: (m) => notices.push(m),
		});
		expect(revokeFn).toHaveBeenCalledWith('rt-2');
		expect(getGoogleRefreshToken(app)).toBeNull();
		expect(getCalendarTimeZone(app)).toBeNull();
		expect(notices).toHaveLength(1);
		expect(notices[0]).toContain('Google Account settings');
	});
});
