// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import type { WorkspaceLeaf } from 'obsidian';
import type { ScheduledItem } from '../../src/core/schedule';
import type { ArchiveDelay } from '../../src/obsidian/archive-delay';
import type { OverdueLook } from '../../src/obsidian/overdue-look';
import './obsidian-dom';

vi.mock('obsidian', () => {
	class ItemView {
		contentEl = document.body.createDiv();
		containerEl = document.body.createDiv();
		app = { scope: {} };
		constructor(public leaf: unknown) {}
		removeChild(): void {}
		onOpen(): Promise<void> {
			return Promise.resolve();
		}
		onClose(): Promise<void> {
			return Promise.resolve();
		}
		onPaneMenu(): void {}
	}
	class FileView extends ItemView {
		allowNoFile = false;
		navigation = true;
		file: unknown = null;
		setState(): Promise<void> {
			return Promise.resolve();
		}
		onLoadFile(): Promise<void> {
			return Promise.resolve();
		}
		onUnloadFile(): Promise<void> {
			return Promise.resolve();
		}
		onRename(): Promise<void> {
			return Promise.resolve();
		}
	}
	return {
		AbstractInputSuggest: class {},
		Component: class {},
		FileView,
		FuzzySuggestModal: class {},
		ItemView,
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
	};
});

const {
	buildSelectedDayHeader,
	CLEAR_DAY_BUTTON_CLASS,
	clearSelectedDayOnEscape,
	EMPTY_DAY_HINT,
	handleScheduleCalendarClick,
	handleScheduleCalendarKeyDown,
	syncScheduleCalendar,
} = await import('../../src/view/schedule-calendar');
const { NO_MATCH_HINT } = await import('../../src/view/filter');
const { onScheduleClick } = await import('../../src/view/schedule-click');
const { ScheduleView } = await import('../../src/view/schedule-view');

afterEach(() => {
	vi.restoreAllMocks();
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

function makeScheduleView(initial: { byList?: boolean } = {}) {
	let byList = initial.byList ?? true;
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
		},
	);
	return { view, setByList: (on: boolean) => { byList = on; } };
}

test('syncScheduleCalendar mounts and updates in place', () => {
	const slot = document.body.createDiv();
	const chosen: string[] = [];
	const markers = new Map([['2026-12-06', { count: 2, hasOpen: true, color: 'blue' as const }]]);

	const grid = syncScheduleCalendar(slot, null, { today: '2026-12-06', selectedDay: null, markers, onChoose: (day) => chosen.push(day) });
	expect(grid.el.hasClass('princelists-schedule-calendar')).toBe(true);
	expect(slot.querySelector('[data-day="2026-12-06"] .princelists-month-grid-dot-blue')).not.toBeNull();

	const updated = syncScheduleCalendar(slot, grid, { today: '2026-12-06', selectedDay: '2026-12-06', markers, onChoose: (day) => chosen.push(day) });
	expect(updated).toBe(grid);
	expect(slot.querySelector('[data-day="2026-12-06"]')?.getAttribute('aria-selected')).toBe('true');
});

test('syncScheduleCalendar takes the week start from navigator.language (#652)', () => {
	const langSpy = vi.spyOn(navigator, 'language', 'get');

	langSpy.mockReturnValue('en-US');
	const usSlot = document.body.createDiv();
	syncScheduleCalendar(usSlot, null, { today: '2026-12-06', selectedDay: null, markers: new Map(), onChoose: () => undefined });
	expect(usSlot.querySelector('thead th')?.getAttribute('abbr')).toBe('Sunday');

	langSpy.mockReturnValue('en-GB');
	const gbSlot = document.body.createDiv();
	syncScheduleCalendar(gbSlot, null, { today: '2026-12-06', selectedDay: null, markers: new Map(), onChoose: () => undefined });
	expect(gbSlot.querySelector('thead th')?.getAttribute('abbr')).toBe('Monday');

	langSpy.mockReturnValue('de-DE');
	const deSlot = document.body.createDiv();
	syncScheduleCalendar(deSlot, null, { today: '2026-12-06', selectedDay: null, markers: new Map(), onChoose: () => undefined });
	expect(deSlot.querySelector('thead th')?.getAttribute('abbr')).toBe('Monday');
});

test('handleScheduleCalendarClick handles Show all and delegates to MonthGrid', () => {
	const draw = vi.fn();
	const chosen: string[] = [];
	const view = {
		layout: {
			byList: () => true,
			setByList: () => undefined,
		},
		selectedDay: '2026-12-06' as string | null,
		calendarGrid: syncScheduleCalendar(document.body.createDiv(), null, {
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

	view.selectedDay = '2026-12-07';
	buildSelectedDayHeader(document.body, '2026-12-07', '2026-12-06');
	const clearBtn = document.body.querySelector<HTMLElement>(`.${CLEAR_DAY_BUTTON_CLASS}`)!;
	expect(document.body.querySelector('[role="heading"]')?.firstChild?.textContent).toBe('Tomorrow');
	expect(document.body.querySelector('.princelists-heading-date')?.textContent).toContain('2026');
	clearBtn.focus();
	expect(handleScheduleCalendarClick(view, clearBtn)).toBe(true);
	expect(view.selectedDay).toBeNull();
	expect(draw).toHaveBeenCalledTimes(1);
	expect(document.activeElement).toBe(view.calendarGrid!.el.querySelector('[data-day="2026-12-07"]'));

	const nonRelative = document.body.createDiv();
	buildSelectedDayHeader(nonRelative, '2026-12-10', '2026-12-06');
	expect(nonRelative.querySelector('[role="heading"]')?.textContent).toContain('2026');
	expect(nonRelative.querySelector('.princelists-heading-date')).toBeNull();
});

test('handleScheduleCalendarKeyDown delegates grid keys and guards Escape in inputs or handled events', () => {
	const draw = vi.fn();
	const grid = syncScheduleCalendar(document.body.createDiv(), null, {
		today: '2026-12-06',
		selectedDay: '2026-12-06',
		markers: new Map(),
		onChoose: () => undefined,
	});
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
	expect(clearSelectedDayOnEscape(view, handled)).toBe(true);
	expect(view.selectedDay).toBe('2026-12-06');

	const composing = new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, cancelable: true });
	expect(clearSelectedDayOnEscape(view, composing)).toBe(true);
	expect(view.selectedDay).toBe('2026-12-06');

	const inInput = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
	input.dispatchEvent(inInput);
	expect(clearSelectedDayOnEscape(view, inInput)).toBe(true);
	expect(view.selectedDay).toBe('2026-12-06');

	view.filter = 'milk';
	const whileFinding = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
	expect(clearSelectedDayOnEscape(view, whileFinding)).toBe(true);
	expect(view.selectedDay).toBe('2026-12-06');

	view.filter = null;
	outsideButton.focus();
	draw.mockImplementationOnce(() => outsideButton.remove());
	const whenClosed = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
	outsideButton.dispatchEvent(whenClosed);
	expect(clearSelectedDayOnEscape(view, whenClosed)).toBe(false);
	expect(view.selectedDay).toBeNull();
	expect(draw).toHaveBeenCalledTimes(1);
	expect(document.activeElement).toBe(grid.el.querySelector('[data-day="2026-12-07"]'));

	// When the month picker is open, clearing the selected day restores focus to the month title, not a hidden cell.
	view.selectedDay = '2026-12-06';
	grid.picking = true;
	const anotherButton = document.body.createEl('button');
	anotherButton.focus();
	draw.mockImplementationOnce(() => anotherButton.remove());
	const whilePicking = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
	anotherButton.dispatchEvent(whilePicking);
	expect(clearSelectedDayOnEscape(view, whilePicking)).toBe(false);
	expect(view.selectedDay).toBeNull();
	expect(document.activeElement).toBe(grid.el.querySelector('.princelists-month-grid-title'));
});

test('ScheduleView.draw shows calendar by default with Overdue, Today and Upcoming, and filters by selected day', () => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date(2026, 11, 6, 12));

	const { view, setByList } = makeScheduleView({ byList: true });
	view.lists.set('Tasks.md', {
		text: '',
		items: [
			scheduled({ day: '2026-12-05', title: 'Pay rent', listPath: 'Home.md', listName: 'Home' }),
			scheduled({ day: '2026-12-06', title: 'Buy milk', listPath: 'Tasks.md', listName: 'Tasks', repeats: true, reminder: { day: '2026-12-06', time: '09:00' } }),
			scheduled({ day: '2026-12-07', title: 'Send report', listPath: 'Work.md', listName: 'Work' }),
		],
	});
	view.draw();

	expect(view.calendarGrid).not.toBeNull();
	expect(Array.from(view.contentEl.querySelectorAll('.princelists-heading')).map((el) => el.firstChild?.textContent)).toEqual(['Overdue', 'Today', 'Upcoming']);
	expect(Array.from(view.contentEl.querySelectorAll('.princelists-heading-count')).map((el) => el.textContent)).toEqual(['1', '1', '1']);
	expect(view.contentEl.querySelector('.princelists-heading-date')?.textContent).toContain('2026');

	// Select Today via the grid's onChoose: hides redundant day label on rows while keeping reminder times
	view.calendarGrid!.options.onChoose('2026-12-06');
	expect(view.contentEl.querySelector('.princelists-schedule-day-header .princelists-heading')?.firstChild?.textContent).toBe('Today');
	expect(view.contentEl.querySelector('.princelists-schedule-day-header .princelists-heading-date')?.textContent).toContain('2026');
	expect(view.contentEl.querySelector(`.${CLEAR_DAY_BUTTON_CLASS}`)?.textContent).toBe('Show all');
	expect(view.contentEl.querySelectorAll('.princelists-schedule-list-heading')).toHaveLength(1);
	expect(view.contentEl.querySelectorAll('.princelists-item')).toHaveLength(1);
	expect(view.contentEl.querySelectorAll('.princelists-when')).toHaveLength(0);
	expect(view.contentEl.querySelectorAll('.princelists-repeat')).toHaveLength(1);
	expect(view.contentEl.querySelectorAll('.princelists-reminder')).toHaveLength(1);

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

	// Tapping the selected day again clears the day filter and restores the groups
	view.calendarGrid!.options.onChoose('2026-12-10');
	expect(view.selectedDay).toBeNull();
	expect(Array.from(view.contentEl.querySelectorAll('.princelists-heading')).map((el) => el.firstChild?.textContent)).toEqual(['Overdue', 'Today', 'Upcoming']);
});

test('ScheduleView.draw hides Overdue when empty and shows empty hints under Today and Upcoming', () => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date(2026, 11, 6, 12));

	const { view } = makeScheduleView({ byList: true });
	view.lists.set('Tasks.md', {
		text: '',
		items: [scheduled({ day: '2026-12-07', title: 'Send report', listPath: 'Work.md', listName: 'Work' })],
	});
	view.draw();

	expect(Array.from(view.contentEl.querySelectorAll('.princelists-heading')).map((el) => el.firstChild?.textContent)).toEqual(['Today', 'Upcoming']);
	expect(Array.from(view.contentEl.querySelectorAll('.princelists-heading-count')).map((el) => el.textContent)).toEqual(['1']);
	expect(view.contentEl.textContent).toContain('No items today.');
	expect(view.contentEl.textContent).not.toContain('No upcoming items.');

	// Collapsing empty Today by clicking anywhere on its heading hides its empty hint
	const clickOn = (el: HTMLElement) => {
		const evt = new MouseEvent('click', { bubbles: true });
		el.dispatchEvent(evt);
		onScheduleClick(view, evt);
	};
	const todayHeading = view.contentEl.querySelectorAll<HTMLElement>('.princelists-heading')[0]!;
	clickOn(todayHeading);
	expect(view.collapsed.has('today')).toBe(true);
	expect(view.contentEl.textContent).not.toContain('No items today.');

	// Clicking the heading's date span expands it again
	const dateSpan = view.contentEl.querySelector<HTMLElement>('.princelists-heading-date')!;
	clickOn(dateSpan);
	expect(view.collapsed.has('today')).toBe(false);
	expect(view.contentEl.textContent).toContain('No items today.');

	// Empty Upcoming renders its own empty hint and omits a count
	view.lists.set('Tasks.md', {
		text: '',
		items: [scheduled({ day: '2026-12-06', title: 'Buy milk', listPath: 'Tasks.md', listName: 'Tasks' })],
	});
	view.draw();
	expect(view.contentEl.textContent).toContain('No upcoming items.');
	expect(Array.from(view.contentEl.querySelectorAll('.princelists-heading-count')).map((el) => el.textContent)).toEqual(['1']);
});
