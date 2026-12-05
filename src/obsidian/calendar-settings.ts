import { Notice, type App, type SettingGroupItem } from 'obsidian';
import { askConfirmTurnOff } from '../view/calendar-modals';
import { CalDavProvider } from './caldav-client';
import { connectCalendarProvider, PROVIDER_NAMES } from './calendar-connect';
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
	selectedProvider?: CalendarProviderPreset;
	redraw?: () => void;
	flushPassword?: () => void;
}

export interface GoogleSettingsAuth {
	startSignIn: () => Promise<void>;
	clearTokens: () => void;
}

type CalDavProviderPreset = Exclude<CalendarProviderPreset, 'google'>;

const USERNAME_LABELS: Record<CalDavProviderPreset, { name: string; desc: string; placeholder: string; passwordDesc: string }> = {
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

export function activeEditingProvider(app: App, state?: CalendarSettingsState): CalendarProviderPreset {
	if (state?.editingAccount && state.selectedProvider) {
		return state.selectedProvider;
	}
	return getCalendarProvider(app);
}

export function getCalendarControlValue(app: App, key: string, state?: CalendarSettingsState): unknown {
	switch (key) {
		case 'calendarEnabled':
			return isCalendarEnabled(app);
		case 'calendarProvider':
			return activeEditingProvider(app, state);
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
				if (state) {
					state.editingAccount = false;
					state.selectedProvider = undefined;
				}
				doRefresh();
				return;
			}
			const choice = await askConfirmTurnOff(app, { isGoogle: getCalendarProvider(app) === 'google' });
			if (choice === 'cancel') {
				doRefresh();
				return;
			}
			const ok = await syncEngine.turnOff(choice === 'delete');
			if (ok && state) {
				state.editingAccount = false;
				state.selectedProvider = undefined;
			}
			doRefresh();
			return;
		}
		case 'calendarProvider': {
			const preset = value as CalendarProviderPreset;
			if (state?.editingAccount) {
				state.selectedProvider = preset;
			} else {
				setCalendarProvider(app, preset);
			}
			(state?.redraw ?? refresh)();
			return;
		}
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
	googleAuth?: GoogleSettingsAuth,
): SettingGroupItem[] {
	const isConnected = () => isCalendarEnabled(app) && getChosenCalendar(app) !== null;
	const showDisconnected = () => !isConnected() && !state.editingAccount;
	const showSetup = () => state.editingAccount;
	const showConnected = () => isConnected() && !state.editingAccount;
	const currentProvider = () => activeEditingProvider(app, state);
	const showCalDavSetup = () => showSetup() && currentProvider() !== 'google';

	const redraws: (() => void)[] = [];
	const notifyRefresh = () => {
		for (const fn of redraws) fn();
		refresh();
	};
	state.redraw = notifyRefresh;

	const usernameItems: SettingGroupItem[] = (Object.keys(USERNAME_LABELS) as CalDavProviderPreset[]).map((preset) => {
		const copy = USERNAME_LABELS[preset];
		return {
			name: copy.name,
			desc: copy.desc,
			visible: () => showSetup() && currentProvider() === preset,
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
			desc: 'Sync dated items to a calendar so your calendar app notifies you on every device. Stored per device.',
			aliases: ['Reminders', 'Calendar alerts', 'Notifications'],
			visible: showDisconnected,
			render: (setting) => {
				setting.addButton((button) =>
					button
						.setButtonText('Connect calendar')
						.setCta()
						.onClick(() => {
							state.editingAccount = true;
							state.selectedProvider = getCalendarProvider(app);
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
						state.selectedProvider = getCalendarProvider(app);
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
				if (!showCalDavSetup()) return false;
				const active = currentProvider();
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
			visible: showCalDavSetup,
			render: (setting) => {
				setting.settingEl.addClass('princelists-calendar-password-row');
				let inputEl: HTMLInputElement | null = null;
				let clearBtn: HTMLButtonElement | null = null;
				const syncPasswordUi = () => {
					const active = currentProvider();
					if (active === 'google') return;
					const saved = hasCalendarPassword(app, active);
					setting.setDesc(USERNAME_LABELS[active].passwordDesc);
					if (inputEl) {
						inputEl.value = '';
						inputEl.placeholder = saved ? 'Saved — type to replace' : 'Paste app password';
					}
					if (clearBtn) clearBtn.hidden = !saved;
				};
				const saveInput = () => {
					const active = currentProvider();
					if (active === 'google') return;
					const trimmed = inputEl?.value.trim() ?? '';
					if (!trimmed) return;
					setCalendarPassword(app, trimmed, active);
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
						const active = currentProvider();
						if (active === 'google') return;
						clearCalendarPassword(app, active);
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
				let testBtn: HTMLButtonElement | null = null;
				let saveBtn: HTMLButtonElement | null = null;
				let googleBtn: HTMLButtonElement | null = null;
				const syncFooterButtons = () => {
					const isGoogle = currentProvider() === 'google';
					if (testBtn) testBtn.hidden = isGoogle;
					if (saveBtn) saveBtn.hidden = isGoogle;
					if (googleBtn) googleBtn.hidden = !isGoogle;
				};
				setting.addButton((button) =>
					button.setButtonText('Cancel').onClick(() => {
						state.editingAccount = false;
						state.selectedProvider = undefined;
						notifyRefresh();
					}),
				);
				setting.addButton((button) => {
					testBtn = button.buttonEl;
					button.setButtonText('Test').onClick(() => {
						state.flushPassword?.();
						void runTestConnection(app, state);
					});
				});
				setting.addButton((button) => {
					saveBtn = button.buttonEl;
					button
						.setButtonText('Save')
						.setCta()
						.onClick(() => {
							state.flushPassword?.();
							void runSignInFlow(app, syncEngine, notifyRefresh, state, googleAuth);
						});
				});
				setting.addButton((button) => {
					googleBtn = button.buttonEl;
					button
						.setButtonText('Sign in with Google')
						.setCta()
						.onClick(() => {
							if (!googleAuth) return;
							void googleAuth.startSignIn().catch((err: unknown) => {
								const msg = err instanceof Error ? err.message : 'Could not start Google sign-in.';
								new Notice(msg);
							});
						});
				});
				syncFooterButtons();
				redraws.push(syncFooterButtons);
			},
		},
	];
}

function buildValidatedCalDavProvider(app: App, providerPreset: CalendarProviderPreset): CalDavProvider | null {
	const serverUrl = effectiveServerUrl(app, providerPreset);
	const username = getCalendarUsername(app);
	const password = getCalendarPassword(app, providerPreset);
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

export async function runTestConnection(app: App, state?: CalendarSettingsState): Promise<boolean> {
	const providerPreset = activeEditingProvider(app, state);
	if (providerPreset === 'google') return false;
	const provider = buildValidatedCalDavProvider(app, providerPreset);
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
	googleAuth?: GoogleSettingsAuth,
): Promise<void> {
	const providerPreset = activeEditingProvider(app, state);
	if (providerPreset === 'google') return;
	const provider = buildValidatedCalDavProvider(app, providerPreset);
	if (!provider) return;

	await connectCalendarProvider({
		app,
		syncEngine,
		provider,
		providerPreset,
		onClearGoogle: () => googleAuth?.clearTokens(),
		onConnected: () => {
			if (state) {
				state.editingAccount = false;
				state.selectedProvider = undefined;
			}
			refresh();
		},
	});
}
