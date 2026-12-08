// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App } from 'obsidian';
import type { PrinceListsCalendar } from '../../src/obsidian/calendar-provider';

vi.mock('obsidian', () => ({
	Modal: class {
		app: App;
		contentEl: HTMLElement;
		titleText = '';
		constructor(app: App) {
			this.app = app;
			this.contentEl = document.createElement('div');
		}
		setTitle(title: string) {
			this.titleText = title;
		}
		open() {
			(this as unknown as { onOpen?: () => void }).onOpen?.();
		}
		close() {
			(this as unknown as { onClose?: () => void }).onClose?.();
		}
	},
}));

import { ChooseCalendarModal, type ChooseCalendarResult } from '../../src/view/calendar-modals';

function makeApp(vaultName = 'Home'): App {
	return { vault: { getName: () => vaultName } } as unknown as App;
}

const CAL_WORK: PrinceListsCalendar = { url: 'https://cal/1/', id: 'princelists-1', displayName: 'PrinceLists – Work' };
const CAL_PERSONAL: PrinceListsCalendar = { url: 'https://cal/2/', id: 'princelists-2', displayName: 'PrinceLists – Personal' };

beforeEach(() => {
	document.body.innerHTML = '';
});

describe('ChooseCalendarModal', () => {
	test('offers existing calendar and Create new calendar when 1 calendar exists (#644)', () => {
		const results: ChooseCalendarResult[] = [];
		const modal = new ChooseCalendarModal(makeApp('Home'), [CAL_WORK], (choice) => results.push(choice));
		modal.open();

		expect(modal.contentEl.querySelector('p')?.textContent).toContain('already has a PrinceLists calendar');
		expect(modal.contentEl.querySelector('p')?.textContent).toContain('"Home"');

		const buttons = Array.from(modal.contentEl.querySelectorAll('button'));
		expect(buttons.map((b) => b.textContent)).toEqual(['PrinceLists – Work', 'Create new calendar', 'Cancel']);

		buttons[1]!.click();
		expect(results).toEqual(['create']);
	});

	test('picks an existing calendar or cancels when multiple calendars exist (#644)', () => {
		const picked: ChooseCalendarResult[] = [];
		const first = new ChooseCalendarModal(makeApp('Home'), [CAL_WORK, CAL_PERSONAL], (choice) => picked.push(choice));
		first.open();

		expect(first.contentEl.querySelector('p')?.textContent).toContain('more than one PrinceLists calendar');
		const firstButtons = Array.from(first.contentEl.querySelectorAll('button'));
		expect(firstButtons.map((b) => b.textContent)).toEqual(['PrinceLists – Work', 'PrinceLists – Personal', 'Create new calendar', 'Cancel']);
		firstButtons[1]!.click();
		expect(picked).toEqual([CAL_PERSONAL]);

		const canceled: ChooseCalendarResult[] = [];
		const second = new ChooseCalendarModal(makeApp('Home'), [CAL_WORK], (choice) => canceled.push(choice));
		second.open();
		const cancelBtn = Array.from(second.contentEl.querySelectorAll('button')).find((b) => b.textContent === 'Cancel')!;
		cancelBtn.click();
		expect(canceled).toEqual([null]);
	});
});
