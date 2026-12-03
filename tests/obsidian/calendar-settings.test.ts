// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, Plugin } from 'obsidian';
import {
	calendarSettingItems,
	isCalendarControlKey,
	setCalendarControlValue,
} from '../../src/obsidian/calendar-settings';
import {
	effectiveServerUrl,
	getCalendarProvider,
	getCalendarServerUrl,
	isCalendarEnabled,
	setCalendarEnabled,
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
	},
}));

function makeApp(): App {
	const storage = new Map<string, unknown>();
	return {
		loadLocalStorage: (key: string) => storage.get(key) ?? null,
		saveLocalStorage: (key: string, data: unknown) => {
			if (data === null) storage.delete(key);
			else storage.set(key, data);
		},
		secretStorage: { getSecret: () => 'app-pw' },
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

	test('shows Server URL only for nextcloud and custom presets', async () => {
		const app = makeApp();
		const engine = makeEngine();
		const refresh = vi.fn();

		const serverVisible = () => {
			const items = calendarSettingItems(app, engine, refresh);
			const serverItem = items.find((i) => 'name' in i && i.name === 'Server URL');
			const vis = serverItem && 'visible' in serverItem ? serverItem.visible : undefined;
			return typeof vis === 'function' ? vis() : Boolean(vis);
		};

		expect(serverVisible()).toBe(false);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'fastmail', refresh);
		expect(serverVisible()).toBe(false);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'nextcloud', refresh);
		expect(serverVisible()).toBe(true);
		await setCalendarControlValue(app, engine, 'calendarProvider', 'custom', refresh);
		expect(serverVisible()).toBe(true);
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
});
