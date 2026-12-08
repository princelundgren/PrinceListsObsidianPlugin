import { Modal, type App } from 'obsidian';
import type { PrinceListsCalendar } from '../obsidian/calendar-provider';

export type ChooseCalendarResult = PrinceListsCalendar | 'create' | null;

export type FirstSignInChoice = 'send' | 'keep' | null;
export type TurnOffChoice = 'delete' | 'keep' | 'cancel';

function addActionButton(container: HTMLElement, text: string, onClick: () => void, variant?: 'cta' | 'warning'): HTMLButtonElement {
	const cls = variant === 'cta' ? 'mod-cta' : variant === 'warning' ? 'mod-warning' : undefined;
	const button = container.createEl('button', { text, cls });
	button.addEventListener('click', onClick);
	return button;
}

export class ChooseCalendarModal extends Modal {
	private settled = false;

	constructor(
		app: App,
		private readonly calendars: PrinceListsCalendar[],
		private readonly onResult: (choice: ChooseCalendarResult) => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Choose a calendar');
		const vaultName = this.app.vault.getName();
		const text = this.calendars.length === 1
			? `This account already has a PrinceLists calendar. Pick it to sync with this vault, or create a new calendar for "${vaultName}".`
			: `This account has more than one PrinceLists calendar. Pick one to sync with this vault, or create a new calendar for "${vaultName}".`;
		this.contentEl.createEl('p', { text });
		const list = this.contentEl.createDiv({ cls: 'princelists-calendar-choices' });
		for (const calendar of this.calendars) {
			addActionButton(list, calendar.displayName, () => this.finish(calendar));
		}
		addActionButton(list, 'Create new calendar', () => this.finish('create'));
		const actions = this.contentEl.createDiv({ cls: 'princelists-modal-actions' });
		addActionButton(actions, 'Cancel', () => this.finish(null));
	}

	override onClose(): void {
		if (!this.settled) this.finish(null);
	}

	private finish(result: ChooseCalendarResult): void {
		if (this.settled) return;
		this.settled = true;
		this.close();
		this.onResult(result);
	}
}

export class FirstSignInDiffModal extends Modal {
	private settled = false;

	constructor(
		app: App,
		private readonly diffCount: number,
		private readonly onResult: (choice: FirstSignInChoice) => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Reminders differ from calendar');
		const noun = this.diffCount === 1 ? '1 reminder differs' : `${this.diffCount} reminders differ`;
		this.contentEl.createEl('p', {
			text: `${noun} between this device's lists and the calendar. Keep the calendar's if this device's files are older than another device's.`,
		});
		const actions = this.contentEl.createDiv({ cls: 'princelists-modal-actions' });
		addActionButton(actions, 'Cancel', () => this.finish(null));
		addActionButton(actions, "Keep the calendar's", () => this.finish('keep'));
		addActionButton(actions, "Send this device's", () => this.finish('send'), 'cta');
	}

	override onClose(): void {
		if (!this.settled) this.finish(null);
	}

	private finish(choice: FirstSignInChoice): void {
		if (this.settled) return;
		this.settled = true;
		this.close();
		this.onResult(choice);
	}
}

export class ConfirmTurnOffModal extends Modal {
	private settled = false;

	constructor(
		app: App,
		private readonly onResult: (choice: TurnOffChoice) => void,
		private readonly isGoogle = false,
	) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Disconnect calendar sync?');
		const body = this.isGoogle
			? 'Delete the PrinceLists calendar too? That calendar belongs to this vault on every device. Deleting it revokes Google access and disconnects all devices. Keeping it disconnects only this device, and its existing reminders will keep notifying, ticked items included.'
			: 'Delete the PrinceLists calendar too? That calendar belongs to this vault on every device. Keeping it means its existing reminders will keep notifying, ticked items included.';
		this.contentEl.createEl('p', { text: body });
		const actions = this.contentEl.createDiv({ cls: 'princelists-modal-actions' });
		addActionButton(actions, 'Cancel', () => this.finish('cancel'));
		addActionButton(actions, 'Keep calendar', () => this.finish('keep'));
		addActionButton(actions, 'Delete calendar', () => this.finish('delete'), 'warning');
	}

	override onClose(): void {
		if (!this.settled) this.finish('cancel');
	}

	private finish(choice: TurnOffChoice): void {
		if (this.settled) return;
		this.settled = true;
		this.close();
		this.onResult(choice);
	}
}

export class CalendarCreatedModal extends Modal {
	private settled = false;

	constructor(
		app: App,
		private readonly calendarName: string,
		private readonly providerName: string,
		private readonly onDone: () => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Calendar created');
		this.contentEl.createEl('p', {
			text: `Created "${this.calendarName}" in ${this.providerName}. You can rename or recolor it in your calendar app anytime — syncing will keep working.`,
		});
		const actions = this.contentEl.createDiv({ cls: 'princelists-modal-actions' });
		addActionButton(actions, 'OK', () => this.finish(), 'cta');
	}

	override onClose(): void {
		if (!this.settled) this.finish();
	}

	private finish(): void {
		if (this.settled) return;
		this.settled = true;
		this.close();
		this.onDone();
	}
}

export function askChooseCalendar(app: App, calendars: PrinceListsCalendar[]): Promise<ChooseCalendarResult> {
	return new Promise((resolve) => new ChooseCalendarModal(app, calendars, resolve).open());
}

export function askFirstSignInDiff(app: App, diffCount: number): Promise<FirstSignInChoice> {
	return new Promise((resolve) => new FirstSignInDiffModal(app, diffCount, resolve).open());
}

export function askConfirmTurnOff(app: App, options?: { isGoogle?: boolean }): Promise<TurnOffChoice> {
	return new Promise((resolve) => new ConfirmTurnOffModal(app, resolve, options?.isGoogle ?? false).open());
}

export function showCalendarCreated(app: App, calendarName: string, providerName: string): Promise<void> {
	return new Promise((resolve) => new CalendarCreatedModal(app, calendarName, providerName, resolve).open());
}
