// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, Plugin } from 'obsidian';
import {
	calendarSettingItems,
	isCalendarControlKey,
	runSignInFlow,
	runTestConnection,
	setCalendarControlValue,
} from '../../src/obsidian/calendar-settings';
import {
	clearCalendarPassword,
	effectiveServerUrl,
	getCalendarPassword,
	getCalendarProvider,
	getCalendarServerUrl,
	getChosenCalendar,
	hasCalendarPassword,
	isCalendarEnabled,
	setCalendarEnabled,
	setCalendarPassword,
	setCalendarServerUrl,
	setCalendarUsername,
	setChosenCalendar,
} from '../../src/obsidian/calendar-store';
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
});
