import { Notice, type App, type SettingGroupItem } from 'obsidian';
import {
	askChooseCalendar,
	askConfirmTurnOff,
	askFirstSignInDiff,
	showCalendarCreated,
} from '../view/calendar-modals';
import { CalDavProvider } from './caldav-client';
import {
	clearCalendarPassword,
	effectiveServerUrl,
	getCalendarPassword,
	getCalendarProvider,
	getCalendarServerUrl,
	getCalendarUsername,
	getChosenCalendar,
	hasCalendarPassword,
	isCalendarEnabled,
	setCalendarEnabled,
	setCalendarPassword,
	setCalendarProvider,
	setCalendarServerUrl,
	setCalendarUsername,
	setChosenCalendar,
	type CalendarProviderPreset,
} from './calendar-store';
import type { CalendarSyncEngine } from './calendar-sync';

export const CALENDAR_CONTROL_KEYS = new Set([
	'calendarEnabled',
	'calendarProvider',
	'calendarServerUrl',
	'calendarUsername',
]);

export interface CalendarSettingsState {
	editingAccount: boolean;
	redraw?: () => void;
	flushPassword?: () => void;
}

const PROVIDER_NAMES: Record<CalendarProviderPreset, string> = {
	icloud: 'Apple iCloud Calendar',
	fastmail: 'Fastmail',
	nextcloud: 'Nextcloud',
	custom: 'Custom CalDAV server',
};

const USERNAME_LABELS: Record<CalendarProviderPreset, { name: string; desc: string; placeholder: string; passwordDesc: string }> = {
	icloud: {
		name: 'Apple Account email',
		desc: 'Your Apple Account email address.',
		placeholder: 'name@example.com',
		passwordDesc: "Create an app-specific password at account.apple.com under Sign-In and Security. Stored in Obsidian's secret store; never shown back.",
	},
	fastmail: {
		name: 'Fastmail email',
		desc: 'Your Fastmail email address.',
		placeholder: 'name@fastmail.com',
		passwordDesc: "Create a CalDAV app password in Fastmail Settings → Privacy & Security. Stored in Obsidian's secret store; never shown back.",
	},
	nextcloud: {
		name: 'Nextcloud user name',
		desc: 'Your Nextcloud user name.',
		placeholder: 'username',
		passwordDesc: "Create an app password in Nextcloud Personal settings → Security. Stored in Obsidian's secret store; never shown back.",
	},
	custom: {
		name: 'User name',
		desc: 'User name for your CalDAV account.',
		placeholder: 'username',
		passwordDesc: "Use a revocable app password. Stored in Obsidian's secret store; never shown back.",
	},
};

export function isCalendarControlKey(key: string): boolean {
	return CALENDAR_CONTROL_KEYS.has(key);
}

export function getCalendarControlValue(app: App, key: string): unknown {
	switch (key) {
		case 'calendarEnabled':
			return isCalendarEnabled(app);
		case 'calendarProvider':
			return getCalendarProvider(app);
		case 'calendarServerUrl':
			return getCalendarServerUrl(app);
		case 'calendarUsername':
			return getCalendarUsername(app);
		default:
			return undefined;
	}
}

export async function setCalendarControlValue(
	app: App,
	syncEngine: CalendarSyncEngine,
	key: string,
	value: unknown,
	refresh: () => void,
	state?: CalendarSettingsState,
): Promise<void> {
	switch (key) {
		case 'calendarEnabled': {
			const next = value === true;
			const doRefresh = state?.redraw ?? refresh;
			if (next) {
				setCalendarEnabled(app, true);
				doRefresh();
				void syncEngine.syncAll();
				return;
			}
			const chosen = getChosenCalendar(app);
			if (!chosen) {
				await syncEngine.turnOff(false);
				if (state) state.editingAccount = false;
				doRefresh();
				return;
			}
			const choice = await askConfirmTurnOff(app);
			if (choice === 'cancel') {
				doRefresh();
				return;
			}
			const ok = await syncEngine.turnOff(choice === 'delete');
			if (ok && state) state.editingAccount = false;
			doRefresh();
			return;
		}
		case 'calendarProvider':
			setCalendarProvider(app, value as CalendarProviderPreset);
			(state?.redraw ?? refresh)();
			return;
		case 'calendarServerUrl':
			setCalendarServerUrl(app, typeof value === 'string' ? value : '');
			return;
		case 'calendarUsername':
			setCalendarUsername(app, typeof value === 'string' ? value : '');
			return;
	}
}

export function calendarSettingItems(
	app: App,
	syncEngine: CalendarSyncEngine,
	refresh: () => void,
	state: CalendarSettingsState = { editingAccount: false },
): SettingGroupItem[] {
	const isConnected = () => isCalendarEnabled(app) && getChosenCalendar(app) !== null;
	const showDisconnected = () => !isConnected() && !state.editingAccount;
	const showSetup = () => state.editingAccount;
	const showConnected = () => isConnected() && !state.editingAccount;

	const redraws: (() => void)[] = [];
	const notifyRefresh = () => {
		for (const fn of redraws) fn();
		refresh();
	};
	state.redraw = notifyRefresh;

	const usernameItems: SettingGroupItem[] = (Object.keys(USERNAME_LABELS) as CalendarProviderPreset[]).map((preset) => {
		const copy = USERNAME_LABELS[preset];
		return {
			name: copy.name,
			desc: copy.desc,
			visible: () => showSetup() && getCalendarProvider(app) === preset,
			render: (setting) => {
				setting.addText((text) => {
					text.inputEl.addClass('princelists-calendar-input');
					text
						.setPlaceholder(copy.placeholder)
						.setValue(getCalendarUsername(app))
						.onChange((val) => setCalendarUsername(app, val));
					redraws.push(() => text.setValue(getCalendarUsername(app)));
				});
			},
		};
	});

	return [
		{
			name: 'Calendar sync',
			desc: 'Sync dated items to a CalDAV calendar so your calendar app notifies you on every device. Stored per device.',
			aliases: ['Reminders', 'Calendar alerts', 'Notifications'],
			visible: showDisconnected,
			render: (setting) => {
				setting.addButton((button) =>
					button
						.setButtonText('Connect calendar')
						.setCta()
						.onClick(() => {
							state.editingAccount = true;
							notifyRefresh();
						}),
				);
			},
		},
		{
			name: 'Calendar sync',
			desc: '',
			aliases: ['Reminders', 'Calendar alerts', 'Notifications'],
			visible: showConnected,
			render: (setting) => {
				const syncStatus = () => {
					const provider = getCalendarProvider(app);
					setting.setDesc(`Connected to ${PROVIDER_NAMES[provider]}.`);
				};
				syncStatus();
				redraws.push(syncStatus);
				setting.addButton((button) =>
					button.setButtonText('Sync now').onClick(() => {
						void syncEngine.sendAllAgain();
					}),
				);
				setting.addButton((button) =>
					button.setButtonText('Edit account').onClick(() => {
						state.editingAccount = true;
						notifyRefresh();
					}),
				);
				setting.addButton((button) =>
					button.setButtonText('Disconnect').onClick(() => {
						void setCalendarControlValue(app, syncEngine, 'calendarEnabled', false, refresh, state);
					}),
				);
			},
		},
		{
			name: 'Calendar service',
			desc: 'Choose your calendar provider. Stored per device.',
			aliases: ['Calendar provider'],
			visible: showSetup,
			control: {
				type: 'dropdown',
				key: 'calendarProvider',
				defaultValue: 'icloud',
				options: PROVIDER_NAMES,
			},
		},
		{
			name: 'Server URL',
			desc: 'Your CalDAV server address (must start with https://).',
			visible: () => {
				if (!showSetup()) return false;
				const active = getCalendarProvider(app);
				return active === 'nextcloud' || active === 'custom';
			},
			render: (setting) => {
				setting.addText((text) => {
					text.inputEl.addClass('princelists-calendar-input');
					text
						.setPlaceholder('https://caldav.example.com/')
						.setValue(getCalendarServerUrl(app))
						.onChange((val) => setCalendarServerUrl(app, val));
					redraws.push(() => text.setValue(getCalendarServerUrl(app)));
				});
			},
		},
		...usernameItems,
		{
			name: 'App password',
			desc: "Use a revocable app password. Stored in Obsidian's secret store; never shown back.",
			visible: showSetup,
			render: (setting) => {
				setting.settingEl.addClass('princelists-calendar-password-row');
				let inputEl: HTMLInputElement | null = null;
				let clearBtn: HTMLButtonElement | null = null;
				const syncPasswordUi = () => {
					const saved = hasCalendarPassword(app);
					setting.setDesc(USERNAME_LABELS[getCalendarProvider(app)].passwordDesc);
					if (inputEl) {
						inputEl.value = '';
						inputEl.placeholder = saved ? 'Saved — type to replace' : 'Paste app password';
					}
					if (clearBtn) clearBtn.hidden = !saved;
				};
				const saveInput = () => {
					const trimmed = inputEl?.value.trim() ?? '';
					if (!trimmed) return;
					setCalendarPassword(app, trimmed);
					syncPasswordUi();
				};
				state.flushPassword = saveInput;

				setting.addText((text) => {
					inputEl = text.inputEl;
					inputEl.type = 'password';
					inputEl.autocomplete = 'off';
					inputEl.addClass('princelists-calendar-input');
					inputEl.addEventListener('change', saveInput);
					inputEl.addEventListener('blur', saveInput);
				});
				setting.addButton((button) => {
					clearBtn = button.buttonEl;
					clearBtn.addClass('princelists-calendar-clear');
					button.setButtonText('Clear').onClick(() => {
						clearCalendarPassword(app);
						syncPasswordUi();
					});
				});
				syncPasswordUi();
				redraws.push(syncPasswordUi);
			},
		},
		{
			name: '',
			desc: '',
			visible: showSetup,
			render: (setting) => {
				setting.addButton((button) =>
					button.setButtonText('Cancel').onClick(() => {
						state.editingAccount = false;
						notifyRefresh();
					}),
				);
				setting.addButton((button) =>
					button.setButtonText('Test').onClick(() => {
						state.flushPassword?.();
						void runTestConnection(app);
					}),
				);
				setting.addButton((button) =>
					button
						.setButtonText('Save')
						.setCta()
						.onClick(() => {
							state.flushPassword?.();
							void runSignInFlow(app, syncEngine, notifyRefresh, state);
						}),
				);
			},
		},
	];
}

function buildValidatedProvider(app: App): CalDavProvider | null {
	const serverUrl = effectiveServerUrl(app);
	const username = getCalendarUsername(app);
	const password = getCalendarPassword(app);
	if (!serverUrl || !username || !password) {
		new Notice('Enter your server, user name, and app password first.');
		return null;
	}
	let parsedUrl: URL;
	try {
		parsedUrl = new URL(serverUrl);
	} catch {
		new Notice('Enter a valid https:// server URL.');
		return null;
	}
	if (parsedUrl.protocol !== 'https:') {
		new Notice('The calendar server URL must start with https://.');
		return null;
	}
	return new CalDavProvider({ serverUrl, username, password });
}

export async function runTestConnection(app: App): Promise<boolean> {
	const provider = buildValidatedProvider(app);
	if (!provider) return false;
	try {
		await provider.discover();
		await provider.listPrinceListsCalendars();
		new Notice('Connection succeeded.');
		return true;
	} catch (err) {
		const msg = err instanceof Error ? err.message : 'Connection failed.';
		new Notice(msg);
		return false;
	}
}

export async function runSignInFlow(
	app: App,
	syncEngine: CalendarSyncEngine,
	refresh: () => void,
	state?: CalendarSettingsState,
): Promise<void> {
	const provider = buildValidatedProvider(app);
	if (!provider) return;

	try {
		await provider.discover();
		const existing = await provider.listPrinceListsCalendars();
		let calendar;
		let isNewCalendar = false;
		if (existing.length === 0) {
			calendar = await provider.createCalendar(`PrinceLists – ${app.vault.getName()}`);
			isNewCalendar = true;
		} else if (existing.length === 1) {
			calendar = existing[0]!;
		} else {
			const picked = await askChooseCalendar(app, existing);
			if (!picked) return;
			calendar = picked;
		}

		const chosenCalendar = { url: calendar.url, id: calendar.id, name: calendar.displayName };
		const inspection = await syncEngine.inspectFirstSignIn(provider, chosenCalendar);
		let mode: 'send' | 'keep' = 'send';
		if (!isNewCalendar && inspection.ops.length > 0) {
			const picked = await askFirstSignInDiff(app, inspection.ops.length);
			if (!picked) return;
			mode = picked;
		}
		setCalendarEnabled(app, true);
		setChosenCalendar(app, chosenCalendar);
		syncEngine.resetHalt();
		await syncEngine.applyFirstSignIn(mode, inspection, provider, chosenCalendar);
		if (state) state.editingAccount = false;
		refresh();
		if (isNewCalendar) {
			await showCalendarCreated(app, calendar.displayName, PROVIDER_NAMES[getCalendarProvider(app)]);
		} else {
			new Notice('Calendar sync connected.');
		}
	} catch (err) {
		const msg = err instanceof Error ? err.message : 'Calendar sign-in failed.';
		new Notice(msg);
	}
}
