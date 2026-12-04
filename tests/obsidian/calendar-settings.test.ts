// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, Plugin } from 'obsidian';
import {
	calendarSettingItems,
	isCalendarControlKey,
	setCalendarControlValue,
} from '../../src/obsidian/calendar-settings';
import {
	clearCalendarPassword,
	effectiveServerUrl,
	getCalendarPassword,
	getCalendarProvider,
	getCalendarServerUrl,
	hasCalendarPassword,
	isCalendarEnabled,
	setCalendarEnabled,
	setCalendarPassword,
	setCalendarServerUrl,
	setChosenCalendar,
} from '../../src/obsidian/calendar-store';
import type { CalendarSyncEngine } from '../../src/obsidian/calendar-sync';
import { DEFAULT_SETTINGS, PrinceListsSettingTab } from '../../src/obsidian/settings';
import type { OverdueLook } from '../../src/obsidian/overdue-look';

const mockTurnOffChoice = vi.fn<() => Promise<'delete' | 'keep' | 'cancel'>>();

vi.mock('../../src/view/calendar-modals', () => ({
	askConfirmTurnOff: () => mockTurnOffChoice(),
	askConfirmHost: vi.fn(async () => true),
	askChooseCalendar: vi.fn(async () => null),
	askFirstSignInDiff: vi.fn(async () => 'send'),
	askConfirmSendAll: vi.fn(async () => true),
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
	} as unknown as CalendarSyncEngine;
}

beforeEach(() => {
	mockTurnOffChoice.mockReset();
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

	test('progressive disclosure hides setup while off, collapses credentials when connected, and shows Server URL only for nextcloud/custom', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();
		const state = { editingAccount: false };

		const isVisible = (name: string) => {
			const items = calendarSettingItems(app, engine, refresh, state);
			const item = items.find((i) => 'name' in i && i.name === name);
			if (!item) return false;
			const vis = 'visible' in item ? item.visible : undefined;
			return typeof vis === 'function' ? vis() : vis !== false;
		};

		// While Calendar sync is off, setup and connected rows are hidden.
		expect(isVisible('Calendar sync')).toBe(true);
		expect(isVisible('Calendar service')).toBe(false);
		expect(isVisible('Server URL')).toBe(false);
		expect(isVisible('Connected calendar')).toBe(false);

		// Turn on without a chosen calendar -> setup rows show; Server URL only for nextcloud/custom.
		setCalendarEnabled(app, true);
		expect(isVisible('Calendar service')).toBe(true);
		expect(isVisible('Server URL')).toBe(false);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'fastmail', refresh);
		expect(isVisible('Server URL')).toBe(false);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'nextcloud', refresh);
		expect(isVisible('Server URL')).toBe(true);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'custom', refresh);
		expect(isVisible('Server URL')).toBe(true);

		// Once connected, credentials collapse behind Connected calendar unless editingAccount is true.
		setChosenCalendar(app, { url: 'https://cal/princelists-1/', id: 'princelists-1', name: 'PrinceLists – Demo' });
		expect(isVisible('Connected calendar')).toBe(true);
		expect(isVisible('Calendar service')).toBe(false);
		expect(isVisible('Server URL')).toBe(false);

		state.editingAccount = true;
		expect(isVisible('Connected calendar')).toBe(false);
		expect(isVisible('Calendar service')).toBe(true);
		expect(isVisible('Server URL')).toBe(true);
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

	test('toggle-off reverts via update() when canceled or when calendar deletion fails (edge 25)', async () => {
		const app = makeApp();
		setCalendarEnabled(app, true);
		setChosenCalendar(app, { url: 'https://cal/princelists-1/', id: 'princelists-1', name: 'PrinceLists – Demo' });

		const turnOff = vi.fn(async () => false);
		const engine = { ...makeEngine(false), turnOff } as unknown as CalendarSyncEngine;
		const refresh = vi.fn();

		mockTurnOffChoice.mockResolvedValueOnce('cancel');
		await setCalendarControlValue(app, engine, 'calendarEnabled', false, refresh);
		expect(isCalendarEnabled(app)).toBe(true);
		expect(refresh).toHaveBeenCalledTimes(1);

		mockTurnOffChoice.mockResolvedValueOnce('delete');
		await setCalendarControlValue(app, engine, 'calendarEnabled', false, refresh);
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
});
