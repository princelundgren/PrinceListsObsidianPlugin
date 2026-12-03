import { Notice, type App, type SettingGroupItem } from 'obsidian';
import {
	askChooseCalendar,
	askConfirmHost,
	askConfirmSendAll,
	askConfirmTurnOff,
	askFirstSignInDiff,
} from '../view/calendar-modals';
import { CalDavProvider } from './caldav-client';
import { CalendarRequestError } from './calendar-provider';
import {
	effectiveServerUrl,
	getAllowedHosts,
	getCalendarPassword,
	getCalendarPasswordKey,
	getCalendarProvider,
	getCalendarServerUrl,
	getCalendarUsername,
	getChosenCalendar,
	isCalendarEnabled,
	setAllowedHosts,
	setCalendarEnabled,
	setCalendarPasswordKey,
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
	'calendarPasswordKey',
]);

const PROVIDER_NAMES: Record<CalendarProviderPreset, string> = {
	icloud: 'Apple iCloud Calendar',
	fastmail: 'Fastmail',
	nextcloud: 'Nextcloud',
	custom: 'Custom CalDAV server',
};

const USERNAME_LABELS: Record<CalendarProviderPreset, { name: string; desc: string; placeholder: string }> = {
	icloud: {
		name: 'Apple Account email',
		desc: 'The email address you sign in to iCloud with. Create an app-specific password at account.apple.com under Sign-In and Security.',
		placeholder: 'name@example.com',
	},
	fastmail: {
		name: 'Fastmail user name',
		desc: 'Your Fastmail email address. Create an app password with CalDAV access in Fastmail Settings → Privacy & Security.',
		placeholder: 'name@fastmail.com',
	},
	nextcloud: {
		name: 'Nextcloud user name',
		desc: 'Your Nextcloud user name. Create an app password in Nextcloud Personal settings → Security → Devices & sessions.',
		placeholder: 'username',
	},
	custom: {
		name: 'CalDAV user name',
		desc: 'User name for your CalDAV account.',
		placeholder: 'username',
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
		case 'calendarPasswordKey':
			return getCalendarPasswordKey(app);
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
): Promise<void> {
	switch (key) {
		case 'calendarEnabled': {
			const next = value === true;
			if (next) {
				setCalendarEnabled(app, true);
				refresh();
				void syncEngine.syncAll();
				return;
			}
			const chosen = getChosenCalendar(app);
			if (!chosen) {
				await syncEngine.turnOff(false);
				refresh();
				return;
			}
			const choice = await askConfirmTurnOff(app, chosen.name);
			if (choice === 'cancel') {
				refresh();
				return;
			}
			await syncEngine.turnOff(choice === 'delete');
			refresh();
			return;
		}
		case 'calendarProvider':
			setCalendarProvider(app, value as CalendarProviderPreset);
			refresh();
			return;
		case 'calendarServerUrl':
			setCalendarServerUrl(app, typeof value === 'string' ? value : '');
			return;
		case 'calendarUsername':
			setCalendarUsername(app, typeof value === 'string' ? value : '');
			return;
		case 'calendarPasswordKey':
			setCalendarPasswordKey(app, typeof value === 'string' ? value : '');
			return;
	}
}

export function calendarSettingItems(
	app: App,
	syncEngine: CalendarSyncEngine,
	refresh: () => void,
): SettingGroupItem[] {
	const provider = getCalendarProvider(app);
	const userCopy = USERNAME_LABELS[provider];
	const chosen = getChosenCalendar(app);

	return [
		{
			name: 'Calendar alerts',
			desc: 'Send dated items to a CalDAV calendar so your calendar app alerts on every device. Stored per device.',
			control: { type: 'toggle', key: 'calendarEnabled', defaultValue: false },
		},
		{
			name: 'Calendar provider',
			desc: 'Choose your calendar service. Stored per device.',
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
				const active = getCalendarProvider(app);
				return active === 'nextcloud' || active === 'custom';
			},
			control: { type: 'text', key: 'calendarServerUrl', defaultValue: '', placeholder: 'https://caldav.example.com/' },
		},
		{
			name: userCopy.name,
			desc: userCopy.desc,
			control: { type: 'text', key: 'calendarUsername', defaultValue: '', placeholder: userCopy.placeholder },
		},
		{
			name: 'App password',
			desc: 'Use an app password that can be revoked on its own. It reaches your account\'s other calendars (and on iCloud, mail and contacts), and other plugins in this vault can read secrets stored in Obsidian.',
			control: { type: 'secret', key: 'calendarPasswordKey', defaultValue: '' },
		},
		{
			name: 'Calendar sign-in',
			desc: chosen ? `Connected to "${chosen.name}".` : 'Sign in to choose or create a calendar for this vault.',
			render: (setting) => {
				setting.addButton((button) =>
					button
						.setButtonText(chosen ? 'Change calendar' : 'Sign in')
						.setDisabled(!isCalendarEnabled(app))
						.onClick(() => void runSignInFlow(app, syncEngine, refresh)),
				);
			},
		},
		{
			name: 'Send all reminders again',
			desc: "Replace PrinceLists' calendar events with what this device's lists ask for.",
			render: (setting) => {
				setting.addButton((button) =>
					button
						.setButtonText('Send all reminders again')
						.setDisabled(!isCalendarEnabled(app) || !getChosenCalendar(app))
						.onClick(async () => {
							if (await askConfirmSendAll(app)) await syncEngine.sendAllAgain();
						}),
				);
			},
		},
	];
}

export async function runSignInFlow(
	app: App,
	syncEngine: CalendarSyncEngine,
	refresh: () => void,
): Promise<void> {
	if (!isCalendarEnabled(app)) return;
	const serverUrl = effectiveServerUrl(app);
	const username = getCalendarUsername(app);
	const password = getCalendarPassword(app);
	if (!serverUrl || !username || !password) {
		new Notice('Enter your server, user name, and app password before signing in.');
		return;
	}
	let parsedUrl: URL;
	try {
		parsedUrl = new URL(serverUrl);
	} catch {
		new Notice('Enter a valid https:// server URL.');
		return;
	}
	if (parsedUrl.protocol !== 'https:') {
		new Notice('The calendar server URL must start with https://.');
		return;
	}

	const allowedHosts = getAllowedHosts(app);
	allowedHosts.add(parsedUrl.host);
	setAllowedHosts(app, allowedHosts);

	const provider = new CalDavProvider({
		serverUrl,
		username,
		password,
		allowedHosts,
		confirmHost: async (host) => {
			const approved = await askConfirmHost(app, host);
			if (approved) {
				allowedHosts.add(host);
				setAllowedHosts(app, allowedHosts);
			}
			return approved;
		},
	});

	try {
		await provider.discover();
		const existing = await provider.listPrinceListsCalendars();
		const vaultName = app.vault.getName();
		const choice = await askChooseCalendar(app, existing, vaultName);
		if (!choice) return;

		const calendar = choice.kind === 'create'
			? await provider.createCalendar(`PrinceLists – ${vaultName}`)
			: choice.calendar;

		const chosenCalendar = { url: calendar.url, id: calendar.id, name: calendar.displayName };
		const inspection = await syncEngine.inspectFirstSignIn(provider, chosenCalendar);
		let mode: 'send' | 'keep' = 'send';
		if (choice.kind !== 'create' && inspection.ops.length > 0) {
			const picked = await askFirstSignInDiff(app, inspection.ops.length);
			if (!picked) return;
			mode = picked;
		}
		setChosenCalendar(app, chosenCalendar);
		syncEngine.resetHalt();
		await syncEngine.applyFirstSignIn(mode, inspection, provider, chosenCalendar);
		refresh();
		new Notice(`Connected to "${calendar.displayName}".`);
	} catch (err) {
		if (err instanceof CalendarRequestError && err.kind === 'host-declined') {
			new Notice('Calendar sign-in canceled.');
			return;
		}
		const msg = err instanceof Error ? err.message : 'Calendar sign-in failed.';
		new Notice(msg);
	}
}
