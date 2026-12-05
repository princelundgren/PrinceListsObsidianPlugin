import { Notice, type App, type SettingGroupItem } from 'obsidian';
import { askConfirmTurnOff } from '../view/calendar-modals';
import { CalDavProvider } from './caldav-client';
import { connectCalendarProvider, PROVIDER_NAMES } from './calendar-connect';
import {
	clearCalendarPassword,
	getCalendarPassword,
	getCalendarProvider,
	getCalendarServerUrl,
	getCalendarUsername,
	getChosenCalendar,
	hasCalendarPassword,
	isCalendarEnabled,
	PROVIDER_PRESET_URLS,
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
	draftServerUrl?: string;
	draftUsername?: string;
	busy?: boolean;
	redraw?: () => void;
	flushPassword?: () => void;
}

export interface GoogleSettingsAuth {
	startSignIn: () => Promise<void>;
	cancelSignIn?: () => void;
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

function activeDraftServerUrl(app: App, state?: CalendarSettingsState): string {
	if (state?.editingAccount && state.draftServerUrl !== undefined) {
		return state.draftServerUrl;
	}
	return getCalendarServerUrl(app);
}

function activeDraftUsername(app: App, state?: CalendarSettingsState): string {
	if (state?.editingAccount && state.draftUsername !== undefined) {
		return state.draftUsername;
	}
	return getCalendarUsername(app);
}

function beginEditing(app: App, state: CalendarSettingsState): void {
	state.editingAccount = true;
	state.selectedProvider = getCalendarProvider(app);
	state.draftServerUrl = getCalendarServerUrl(app);
	state.draftUsername = getCalendarUsername(app);
}

export function clearEditing(state: CalendarSettingsState): void {
	state.editingAccount = false;
	state.selectedProvider = undefined;
	state.draftServerUrl = undefined;
	state.draftUsername = undefined;
}

function runExclusive(state: CalendarSettingsState, task: () => Promise<unknown>): void {
	if (state.busy) return;
	state.busy = true;
	let promise: Promise<unknown>;
	try {
		promise = task();
	} catch (err: unknown) {
		console.error('PrinceLists: calendar settings action failed', err);
		state.busy = false;
		return;
	}
	void promise
		.catch((err: unknown) => {
			console.error('PrinceLists: calendar settings action failed', err);
		})
		.finally(() => {
			state.busy = false;
		});
}

export function getCalendarControlValue(app: App, key: string, state?: CalendarSettingsState): unknown {
	switch (key) {
		case 'calendarEnabled':
			return isCalendarEnabled(app);
		case 'calendarProvider':
			return activeEditingProvider(app, state);
		case 'calendarServerUrl':
			return activeDraftServerUrl(app, state);
		case 'calendarUsername':
			return activeDraftUsername(app, state);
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
				if (state) clearEditing(state);
				doRefresh();
				return;
			}
			const choice = await askConfirmTurnOff(app, { isGoogle: getCalendarProvider(app) === 'google' });
			if (choice === 'cancel') {
				doRefresh();
				return;
			}
			const ok = await syncEngine.turnOff(choice === 'delete');
			if (ok && state) clearEditing(state);
			doRefresh();
			return;
		}
		case 'calendarProvider': {
			const preset = value as CalendarProviderPreset;
			if (state?.editingAccount) {
				state.selectedProvider = preset;
				const presetUrl = PROVIDER_PRESET_URLS[preset];
				if (presetUrl) {
					state.draftServerUrl = presetUrl;
				} else {
					const current = activeDraftServerUrl(app, state);
					if (Object.values(PROVIDER_PRESET_URLS).includes(current)) {
						state.draftServerUrl = '';
					}
				}
			} else {
				setCalendarProvider(app, preset);
			}
			(state?.redraw ?? refresh)();
			return;
		}
		case 'calendarServerUrl': {
			const url = typeof value === 'string' ? value : '';
			if (state?.editingAccount) {
				state.draftServerUrl = url;
			} else {
				setCalendarServerUrl(app, url);
			}
			return;
		}
		case 'calendarUsername': {
			const username = typeof value === 'string' ? value : '';
			if (state?.editingAccount) {
				state.draftUsername = username;
			} else {
				setCalendarUsername(app, username);
			}
			return;
		}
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
						.setValue(activeDraftUsername(app, state))
						.onChange((val) => { state.draftUsername = val; });
					redraws.push(() => text.setValue(activeDraftUsername(app, state)));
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
							beginEditing(app, state);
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
						beginEditing(app, state);
						notifyRefresh();
					}),
				);
				setting.addButton((button) =>
					button.setButtonText('Disconnect').onClick(() => {
						runExclusive(state, () => setCalendarControlValue(app, syncEngine, 'calendarEnabled', false, refresh, state));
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
						.setValue(activeDraftServerUrl(app, state))
						.onChange((val) => { state.draftServerUrl = val; });
					redraws.push(() => text.setValue(activeDraftServerUrl(app, state)));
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
			visible: showCalDavSetup,
			render: (setting) => {
				setting.addButton((button) =>
					button.setButtonText('Cancel').onClick(() => {
						if (state.busy) return;
						googleAuth?.cancelSignIn?.();
						clearEditing(state);
						notifyRefresh();
					}),
				);
				setting.addButton((button) =>
					button.setButtonText('Test').onClick(() => {
						runExclusive(state, () => {
							state.flushPassword?.();
							return runTestConnection(app, state);
						});
					}),
				);
				setting.addButton((button) =>
					button
						.setButtonText('Save')
						.setCta()
						.onClick(() => {
							runExclusive(state, () => {
								state.flushPassword?.();
								return runSignInFlow(app, syncEngine, notifyRefresh, state, googleAuth);
							});
						}),
				);
			},
		},
		{
			name: '',
			desc: '',
			visible: () => showSetup() && currentProvider() === 'google',
			render: (setting) => {
				setting.addButton((button) =>
					button.setButtonText('Cancel').onClick(() => {
						googleAuth?.cancelSignIn?.();
						clearEditing(state);
						notifyRefresh();
					}),
				);
				setting.addButton((button) =>
					button
						.setButtonText('Sign in with Google')
						.setCta()
						.onClick(() => {
							if (!googleAuth) return;
							runExclusive(state, () =>
								googleAuth.startSignIn().catch((err: unknown) => {
									const msg = err instanceof Error ? err.message : 'Could not start Google sign-in.';
									new Notice(msg);
								}),
							);
						}),
				);
			},
		},
	];
}

function buildValidatedCalDavProvider(
	app: App,
	providerPreset: CalendarProviderPreset,
	state?: CalendarSettingsState,
): { provider: CalDavProvider; serverUrl: string; username: string } | null {
	const serverUrl = PROVIDER_PRESET_URLS[providerPreset] ?? activeDraftServerUrl(app, state).trim();
	const username = activeDraftUsername(app, state).trim();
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
	return { provider: new CalDavProvider({ serverUrl, username, password }), serverUrl, username };
}

export async function runTestConnection(app: App, state?: CalendarSettingsState): Promise<boolean> {
	const providerPreset = activeEditingProvider(app, state);
	if (providerPreset === 'google') return false;
	const built = buildValidatedCalDavProvider(app, providerPreset, state);
	if (!built) return false;
	try {
		await built.provider.discover();
		await built.provider.listPrinceListsCalendars();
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
	const built = buildValidatedCalDavProvider(app, providerPreset, state);
	if (!built) return;

	await connectCalendarProvider({
		app,
		syncEngine,
		provider: built.provider,
		providerPreset,
		onClearGoogle: () => {
			googleAuth?.cancelSignIn?.();
			googleAuth?.clearTokens();
		},
		onConnected: () => {
			setCalendarServerUrl(app, built.serverUrl);
			setCalendarUsername(app, built.username);
			if (state) clearEditing(state);
			refresh();
		},
	});
}
