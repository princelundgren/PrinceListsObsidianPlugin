import { Modal, type App } from 'obsidian';
import type { PrinceListsCalendar } from '../obsidian/calendar-provider';

export type ChooseCalendarResult = PrinceListsCalendar | null;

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
		this.contentEl.createEl('p', {
			text: 'This account has more than one PrinceLists calendar. Pick the one to sync with.',
		});
		const list = this.contentEl.createDiv({ cls: 'princelists-calendar-choices' });
		for (const calendar of this.calendars) {
			addActionButton(list, calendar.displayName, () => this.finish(calendar));
		}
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

export class ConfirmSendAllModal extends Modal {
	private settled = false;

	constructor(
		app: App,
		private readonly onResult: (confirmed: boolean) => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Sync all reminders now?');
		this.contentEl.createEl('p', {
			text: "This replaces PrinceLists' reminders in the calendar with what this device's lists ask for. Use it on a device whose lists are up to date.",
		});
		const actions = this.contentEl.createDiv({ cls: 'princelists-modal-actions' });
		addActionButton(actions, 'Cancel', () => this.finish(false));
		addActionButton(actions, 'Sync all reminders', () => this.finish(true), 'cta');
	}

	override onClose(): void {
		if (!this.settled) this.finish(false);
	}

	private finish(confirmed: boolean): void {
		if (this.settled) return;
		this.settled = true;
		this.close();
		this.onResult(confirmed);
	}
}

export class ConfirmTurnOffModal extends Modal {
	private settled = false;

	constructor(
		app: App,
		private readonly calendarName: string,
		private readonly onResult: (choice: TurnOffChoice) => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Turn off calendar sync?');
		this.contentEl.createEl('p', {
			text: `Delete "${this.calendarName}" too? That calendar belongs to this vault on every device. Keeping it means its existing reminders will keep notifying, ticked items included.`,
		});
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

export function askChooseCalendar(app: App, calendars: PrinceListsCalendar[]): Promise<ChooseCalendarResult> {
	return new Promise((resolve) => new ChooseCalendarModal(app, calendars, resolve).open());
}

export function askFirstSignInDiff(app: App, diffCount: number): Promise<FirstSignInChoice> {
	return new Promise((resolve) => new FirstSignInDiffModal(app, diffCount, resolve).open());
}

export function askConfirmSendAll(app: App): Promise<boolean> {
	return new Promise((resolve) => new ConfirmSendAllModal(app, resolve).open());
}

export function askConfirmTurnOff(app: App, calendarName: string): Promise<TurnOffChoice> {
	return new Promise((resolve) => new ConfirmTurnOffModal(app, calendarName, resolve).open());
}
