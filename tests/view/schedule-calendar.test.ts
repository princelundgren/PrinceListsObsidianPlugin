// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import type { WorkspaceLeaf } from 'obsidian';
import type { ScheduledItem } from '../../src/core/schedule';
import type { ArchiveDelay } from '../../src/obsidian/archive-delay';
import type { OverdueLook } from '../../src/obsidian/overdue-look';
import './obsidian-dom';

vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Component: class {},
	FuzzySuggestModal: class {},
	ItemView: class {
		contentEl = document.body.createDiv();
		containerEl = document.body.createDiv();
		app = { scope: {} };
		constructor(public leaf: unknown) {}
		removeChild(): void {}
	},
	MarkdownRenderChild: class {},
	Modal: class {},
	Platform: { isMobile: false, isPhone: false },
	Scope: class {
		register(): void {}
	},
	TextFileView: class {},
	debounce: (fn: (...args: unknown[]) => void) => Object.assign(fn, { cancel: () => undefined }),
	getLanguage: () => 'en',
	prepareSimpleSearch: (word: string) => (text: string) => (text.toLowerCase().includes(word.toLowerCase()) ? { score: 0, matches: [[0, word.length]] } : null),
	setIcon: () => undefined,
	setTooltip: (el: HTMLElement, text: string) => el.setAttribute('aria-label', text),
}));

const {
	buildSelectedDayHeader,
	CALENDAR_BUTTON_CLASS,
	CLEAR_DAY_BUTTON_CLASS,
	EMPTY_DAY_HINT,
	handleScheduleCalendarClick,
	handleScheduleCalendarKeyDown,
	syncCalendarButton,
	syncScheduleCalendar,
} = await import('../../src/view/schedule-calendar');
const { NO_MATCH_HINT } = await import('../../src/view/filter');
const { ScheduleView } = await import('../../src/view/schedule-view');

afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
});

function scheduled(overrides: Partial<ScheduledItem> & { day: string; title: string }): ScheduledItem {
	return {
		listPath: 'Tasks.md',
		listName: 'Tasks',
		titleLine: 1,
		line: `- [ ] ${overrides.title} ⏳ ${overrides.day}`,
		starred: false,
		tags: [],
		tailTags: [],
		carried: [],
		repeats: false,
		reminder: null,
		done: false,
		order: 0,
		notes: '',
		...overrides,
	};
}

function makeScheduleView(initial: { byList?: boolean; showCalendar?: boolean } = {}) {
	let byList = initial.byList ?? true;
	let showCalendar = initial.showCalendar ?? true;
	const archiveDelay = { ms: 24 * 60 * 60 * 1000, onChange: () => undefined } as unknown as ArchiveDelay;
	const overdueLook = {
		style: {
			label: 'yesterday-or-date',
			overdueColor: 'red',
			todayColor: 'blue',
			upcomingColor: 'purple',
			starColor: 'none',
			tagColor: 'none',
			defaultReminderTime: '09:00',
		},
		onChange: () => undefined,
	} as unknown as OverdueLook;
	const view = new ScheduleView(
		{} as WorkspaceLeaf,
		archiveDelay,
		overdueLook,
		() => 'always',
		{
			byList: () => byList,
			setByList: (on) => { byList = on; view.render(); },
			showCalendar: () => showCalendar,
			setShowCalendar: (on) => { showCalendar = on; view.render(); },
		},
	);
	return { view, setByList: (on: boolean) => { byList = on; }, setShowCalendar: (on: boolean) => { showCalendar = on; } };
}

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

test('handleScheduleCalendarClick toggles calendar, handles Show all, and delegates to MonthGrid', () => {
	let showCalendar = true;
	const draw = vi.fn();
	const chosen: string[] = [];
	const view = {
		layout: {
			byList: () => true,
			setByList: () => undefined,
			showCalendar: () => showCalendar,
			setShowCalendar: (on: boolean) => { showCalendar = on; },
		},
		selectedDay: '2026-12-06' as string | null,
		calendarGrid: syncScheduleCalendar(document.body.createDiv(), null, true, {
			today: '2026-12-06',
			selectedDay: '2026-12-06',
			markers: new Map(),
			onChoose: (day) => chosen.push(day),
		}),
		filter: null as string | null,
		draw,
	} as unknown as InstanceType<typeof ScheduleView>;

	const cell = view.calendarGrid!.el.querySelector<HTMLElement>('[data-day="2026-12-07"]')!;
	expect(handleScheduleCalendarClick(view, cell)).toBe(true);
	expect(chosen).toEqual(['2026-12-07']);

	const toggleBtn = document.body.createEl('button', { cls: CALENDAR_BUTTON_CLASS });
	expect(handleScheduleCalendarClick(view, toggleBtn)).toBe(true);
	expect(showCalendar).toBe(false);
	expect(view.selectedDay).toBeNull();

	view.selectedDay = '2026-12-07';
	buildSelectedDayHeader(document.body, '2026-12-07', '2026-12-06');
	const clearBtn = document.body.querySelector<HTMLElement>(`.${CLEAR_DAY_BUTTON_CLASS}`)!;
	expect(document.body.querySelector('[role="heading"]')?.textContent).toBe('Tomorrow');
	clearBtn.focus();
	expect(handleScheduleCalendarClick(view, clearBtn)).toBe(true);
	expect(view.selectedDay).toBeNull();
	expect(draw).toHaveBeenCalledTimes(1);
	expect(document.activeElement).toBe(view.calendarGrid!.el.querySelector('[data-day="2026-12-07"]'));
});

test('handleScheduleCalendarKeyDown delegates grid keys and guards Escape in inputs or handled events', () => {
	const draw = vi.fn();
	const grid = syncScheduleCalendar(document.body.createDiv(), null, true, {
		today: '2026-12-06',
		selectedDay: '2026-12-06',
		markers: new Map(),
		onChoose: () => undefined,
	})!;
	const view = {
		selectedDay: '2026-12-06' as string | null,
		calendarGrid: grid,
		filter: null as string | null,
		draw,
	} as unknown as InstanceType<typeof ScheduleView>;

	const dayCell = grid.el.querySelector<HTMLElement>('[data-day="2026-12-06"]')!;
	const arrow = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true, bubbles: true });
	dayCell.dispatchEvent(arrow);
	handleScheduleCalendarKeyDown(view, arrow);
	expect(grid.focusDay).toBe('2026-12-07');
	expect(view.selectedDay).toBe('2026-12-06');

	const input = document.body.createEl('input');
	for (const key of ['ArrowLeft', 'Home', 'Escape']) {
		const evt = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true });
		input.dispatchEvent(evt);
		handleScheduleCalendarKeyDown(view, evt);
		expect(grid.focusDay).toBe('2026-12-07');
		expect(view.selectedDay).toBe('2026-12-06');
		expect(evt.defaultPrevented).toBe(false);
	}

	const outsideButton = document.body.createEl('button');
	const spaceOutside = new KeyboardEvent('keydown', { key: ' ', cancelable: true, bubbles: true });
	outsideButton.dispatchEvent(spaceOutside);
	handleScheduleCalendarKeyDown(view, spaceOutside);
	expect(grid.focusDay).toBe('2026-12-07');
	expect(spaceOutside.defaultPrevented).toBe(false);

	const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
	handled.preventDefault();
	handleScheduleCalendarKeyDown(view, handled);
	expect(view.selectedDay).toBe('2026-12-06');

	view.filter = 'milk';
	const whileFinding = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
	handleScheduleCalendarKeyDown(view, whileFinding);
	expect(view.selectedDay).toBe('2026-12-06');
	expect(whileFinding.defaultPrevented).toBe(false);

	view.filter = null;
	outsideButton.focus();
	draw.mockImplementationOnce(() => outsideButton.remove());
	const whenClosed = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
	outsideButton.dispatchEvent(whenClosed);
	handleScheduleCalendarKeyDown(view, whenClosed);
	expect(view.selectedDay).toBeNull();
	expect(whenClosed.defaultPrevented).toBe(true);
	expect(draw).toHaveBeenCalledTimes(1);
	expect(document.activeElement).toBe(grid.el.querySelector('[data-day="2026-12-07"]'));
});

test('ScheduleView.draw renders selected day with grouping, empty/no-match hints, and restores groups on hide', () => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date(2026, 11, 6, 12));

	const { view, setByList, setShowCalendar } = makeScheduleView({ byList: true, showCalendar: true });
	view.lists.set('Tasks.md', {
		text: '',
		items: [
			scheduled({ day: '2026-12-06', title: 'Buy milk', listPath: 'Tasks.md', listName: 'Tasks' }),
			scheduled({ day: '2026-12-07', title: 'Send report', listPath: 'Work.md', listName: 'Work' }),
		],
	});
	view.draw();

	expect(view.calendarGrid).not.toBeNull();
	expect(Array.from(view.contentEl.querySelectorAll('.princelists-heading')).map((el) => el.firstChild?.textContent)).toEqual(['Today', 'Tomorrow']);

	// Select Today via the grid's onChoose
	view.calendarGrid!.options.onChoose('2026-12-06');
	expect(view.contentEl.querySelector('.princelists-schedule-day-header .princelists-heading')?.textContent).toBe('Today');
	expect(view.contentEl.querySelector(`.${CLEAR_DAY_BUTTON_CLASS}`)?.textContent).toBe('Show all');
	expect(view.contentEl.querySelectorAll('.princelists-schedule-list-heading')).toHaveLength(1);
	expect(view.contentEl.querySelectorAll('.princelists-item')).toHaveLength(1);

	// Switch to flat Sort by date mode under the selected day
	setByList(false);
	view.draw();
	expect(view.contentEl.querySelectorAll('.princelists-schedule-list-heading')).toHaveLength(0);
	expect(view.contentEl.querySelectorAll('.princelists-item')).toHaveLength(1);

	// Active starred filter hides the item on that day -> NO_MATCH_HINT
	view.starredOnly = true;
	view.draw();
	expect(view.contentEl.textContent).toContain(NO_MATCH_HINT);

	// Select an empty day -> EMPTY_DAY_HINT
	view.starredOnly = false;
	view.calendarGrid!.options.onChoose('2026-12-10');
	expect(view.contentEl.textContent).toContain(EMPTY_DAY_HINT);

	// Hiding the calendar clears selectedDay and restores the group headings
	setShowCalendar(false);
	view.draw();
	expect(view.selectedDay).toBeNull();
	expect(view.calendarGrid).toBeNull();
	expect(Array.from(view.contentEl.querySelectorAll('.princelists-heading')).map((el) => el.firstChild?.textContent)).toEqual(['Today', 'Tomorrow']);
});
