// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import type { ScheduleView } from '../../src/view/schedule-view';
import './obsidian-dom';

vi.mock('obsidian', () => ({
	Platform: { isMobile: false },
	getLanguage: () => 'en',
	setIcon: () => undefined,
	setTooltip: (el: HTMLElement, text: string) => el.setAttribute('aria-label', text),
}));

const {
	buildSelectedDayHeader,
	CALENDAR_BUTTON_CLASS,
	CLEAR_DAY_BUTTON_CLASS,
	handleScheduleCalendarClick,
	handleScheduleCalendarKeyDown,
	syncCalendarButton,
	syncScheduleCalendar,
} = await import('../../src/view/schedule-calendar');

afterEach(() => {
	document.body.replaceChildren();
});

test('syncCalendarButton toggles active class, aria-pressed, and tooltip', () => {
	const button = document.body.createEl('button', { cls: CALENDAR_BUTTON_CLASS });
	syncCalendarButton(button, false);
	expect(button.hasClass('princelists-calendar-open')).toBe(false);
	expect(button.getAttribute('aria-pressed')).toBe('false');
	expect(button.getAttribute('aria-label')).toBe('Show calendar');

	syncCalendarButton(button, true);
	expect(button.hasClass('princelists-calendar-open')).toBe(true);
	expect(button.getAttribute('aria-pressed')).toBe('true');
	expect(button.getAttribute('aria-label')).toBe('Hide calendar');
});

test('syncScheduleCalendar mounts, updates in place, and clears when closed', () => {
	const slot = document.body.createDiv();
	const chosen: string[] = [];
	const markers = new Map([['2026-12-06', { count: 2, hasOpen: true, color: 'blue' as const }]]);

	const grid = syncScheduleCalendar(slot, null, true, { today: '2026-12-06', selectedDay: null, markers, onChoose: (day) => chosen.push(day) });
	expect(grid).not.toBeNull();
	expect(grid?.el.hasClass('princelists-schedule-calendar')).toBe(true);
	expect(slot.querySelector('[data-day="2026-12-06"] .princelists-month-grid-dot-blue')).not.toBeNull();

	const updated = syncScheduleCalendar(slot, grid, true, { today: '2026-12-06', selectedDay: '2026-12-06', markers, onChoose: (day) => chosen.push(day) });
	expect(updated).toBe(grid);
	expect(slot.querySelector('[data-day="2026-12-06"]')?.getAttribute('aria-selected')).toBe('true');

	const closed = syncScheduleCalendar(slot, updated, false, { today: '2026-12-06', selectedDay: null, markers, onChoose: () => undefined });
	expect(closed).toBeNull();
	expect(slot.children).toHaveLength(0);
});

test('handleScheduleCalendarClick toggles calendar, clears selectedDay on hide, and handles Show all', () => {
	let showCalendar = true;
	const draw = vi.fn();
	const view = {
		grouping: {
			byList: () => true,
			setByList: () => undefined,
			showCalendar: () => showCalendar,
			setShowCalendar: (on: boolean) => { showCalendar = on; },
		},
		selectedDay: '2026-12-06' as string | null,
		calendarGrid: null,
		filter: null as string | null,
		draw,
	} as unknown as ScheduleView;

	const toggleBtn = document.body.createEl('button', { cls: CALENDAR_BUTTON_CLASS });
	expect(handleScheduleCalendarClick(view, toggleBtn)).toBe(true);
	expect(showCalendar).toBe(false);
	expect(view.selectedDay).toBeNull();

	view.selectedDay = '2026-12-07';
	buildSelectedDayHeader(document.body, '2026-12-07', '2026-12-06');
	const clearBtn = document.body.querySelector<HTMLElement>(`.${CLEAR_DAY_BUTTON_CLASS}`)!;
	expect(document.body.querySelector('[role="heading"]')?.textContent).toBe('Tomorrow');
	expect(handleScheduleCalendarClick(view, clearBtn)).toBe(true);
	expect(view.selectedDay).toBeNull();
	expect(draw).toHaveBeenCalledTimes(1);
});

test('handleScheduleCalendarKeyDown clears selectedDay on Escape only when Find is closed', () => {
	const draw = vi.fn();
	const view = {
		selectedDay: '2026-12-06' as string | null,
		calendarGrid: null,
		filter: 'milk' as string | null,
		draw,
	} as unknown as ScheduleView;

	const whileFinding = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
	handleScheduleCalendarKeyDown(view, whileFinding);
	expect(view.selectedDay).toBe('2026-12-06');
	expect(whileFinding.defaultPrevented).toBe(false);

	view.filter = null;
	const whenClosed = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
	handleScheduleCalendarKeyDown(view, whenClosed);
	expect(view.selectedDay).toBeNull();
	expect(whenClosed.defaultPrevented).toBe(true);
	expect(draw).toHaveBeenCalledTimes(1);
});
