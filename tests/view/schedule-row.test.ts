// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { OverdueStyle } from '../../src/core/overdue';
import { buildListHeading, buildScheduleRow } from '../../src/view/schedule-row';
import './obsidian-dom';

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false },
	getLanguage: () => 'en',
	setIcon: (el: HTMLElement, icon: string) => { el.dataset.icon = icon; },
	setTooltip: (el: HTMLElement, tip: string, options?: { placement?: string }) => {
		el.setAttribute('aria-label', tip);
		if (options?.placement) el.dataset.tooltipPlacement = options.placement;
	},
}));

vi.mock('../../src/view/notes', () => ({
	renderInline: (_host: unknown, _path: string, el: HTMLElement, text: string) => {
		el.textContent = text;
		return null;
	},
}));

afterEach(() => {
	document.body.replaceChildren();
});

describe('schedule list headings and rows', () => {
	test('hides folder inline by default and puts full path in top-placed tooltip on name only', () => {
		const heading = buildListHeading({ listPath: 'Home/Chores.md', listName: 'Chores', folder: 'Home', items: [] });
		const label = heading.querySelector<HTMLElement>('.princelists-schedule-list-label');
		const name = heading.querySelector<HTMLElement>('.princelists-schedule-list-name');
		expect(name?.textContent).toBe('Chores');
		expect(heading.querySelector('.princelists-schedule-list-folder')).toBeNull();
		expect(label?.getAttribute('aria-label')).toBeNull();
		expect(name?.getAttribute('aria-label')).toBe('Home/Chores');
		expect(name?.dataset.tooltipPlacement).toBe('top');
	});

	test('shows folder inline when disambiguating duplicate list names', () => {
		const heading = buildListHeading({ listPath: 'Work/Todo.md', listName: 'Todo', folder: 'Work', items: [] }, true);
		expect(heading.querySelector('.princelists-schedule-list-folder')?.textContent).toBe('Work');
	});

	test('groups star, date, repeat and reminder inside schedule-meta', () => {
		const { rowEl } = buildScheduleRow(
			{} as never,
			{
				listPath: 'Home/Chores.md',
				listName: 'Chores',
				titleLine: 0,
				line: '- [ ] Water plants',
				title: 'Water plants',
				done: false,
				starred: true,
				day: '2026-12-07',
				repeats: true,
				reminder: { day: '2026-12-07', time: '09:00' },
				tailTags: ['home'],
				tags: ['home'],
				carried: ['home'],
				order: 0,
				notes: '',
			},
			'2026-12-08',
			{
				showsList: false,
				overdue: {
					label: 'yesterday-or-date',
					overdueColor: 'none',
					todayColor: 'none',
					upcomingColor: 'none',
					starColor: 'yellow',
					tagColor: 'none',
					defaultReminderTime: '09:00',
				} satisfies OverdueStyle,
			},
		);
		const meta = rowEl.querySelector('.princelists-schedule-meta');
		expect(rowEl.querySelector('.princelists-schedule-text')?.classList.contains('princelists-has-meta')).toBe(true);
		expect(meta).not.toBeNull();
		expect(meta?.querySelector('.princelists-star')).not.toBeNull();
		expect(meta?.querySelector('.princelists-repeat')).not.toBeNull();
		expect(meta?.querySelector('.princelists-when')).not.toBeNull();
		expect(meta?.querySelector('.princelists-reminder')).not.toBeNull();
	});

	test('omits schedule-meta and princelists-has-meta when no row marks are shown', () => {
		const { rowEl } = buildScheduleRow(
			{} as never,
			{
				listPath: 'Home/Chores.md',
				listName: 'Chores',
				titleLine: 0,
				line: '- [ ] Water plants',
				title: 'Water plants',
				done: false,
				starred: false,
				day: '2026-12-08',
				repeats: false,
				reminder: null,
				tailTags: [],
				tags: [],
				carried: [],
				order: 0,
				notes: '',
			},
			'2026-12-08',
			{
				showsList: true,
				showsDay: false,
				overdue: {
					label: 'yesterday-or-date',
					overdueColor: 'none',
					todayColor: 'none',
					upcomingColor: 'none',
					starColor: 'yellow',
					tagColor: 'none',
					defaultReminderTime: '09:00',
				} satisfies OverdueStyle,
			},
		);
		expect(rowEl.querySelector('.princelists-schedule-meta')).toBeNull();
		expect(rowEl.querySelector('.princelists-schedule-text')?.classList.contains('princelists-has-meta')).toBe(false);
	});
});
