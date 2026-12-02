// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import './obsidian-dom';

vi.mock('obsidian', () => ({ getLanguage: () => 'en-GB', setIcon: vi.fn() }));

const { addReminder } = await import('../../src/view/row-marks');

const TODAY = '2026-12-01';

function row(withWhen: boolean): HTMLElement {
	const rowEl = document.createElement('div');
	rowEl.createSpan({ cls: 'princelists-title', text: 'Bins' });
	if (withWhen) rowEl.createSpan({ cls: 'princelists-when', text: 'Thursday' });
	rowEl.createSpan({ cls: 'princelists-repeat' });
	return rowEl;
}

describe('addReminder', () => {
	test('goes right after the row’s day', () => {
		const rowEl = row(true);
		addReminder(rowEl, { day: '2026-12-03', time: '18:05' }, '2026-12-03', TODAY, '09:00');
		expect([...rowEl.children].map((el) => el.className)).toEqual(['princelists-title', 'princelists-when', 'princelists-reminder', 'princelists-repeat']);
	});

	test('goes at the row’s end when it shows no day', () => {
		const rowEl = row(false);
		addReminder(rowEl, { day: '2026-12-03', time: '18:05' }, null, TODAY, '09:00');
		expect(rowEl.lastElementChild?.className).toBe('princelists-reminder');
	});

	test('says Reminder and its label to a screen reader', () => {
		const rowEl = row(false);
		addReminder(rowEl, { day: '2026-12-03', time: null }, null, TODAY, '09:00');
		expect(rowEl.querySelector('.princelists-reminder .princelists-spoken')?.textContent).toBe('Reminder Thursday 9:00');
	});
});
