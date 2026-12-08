import { Platform, setIcon } from 'obsidian';
import { dayCellCountLabel, dayInMonth, moveDay, monthOf, monthWeeks, stepMonth, type GridKey, type Month, type MonthGridMarker, type Weekday } from '../core/month-grid';
import { utcOf, utcTime } from '../core/when';

export interface MonthGridOptions {
	chosen: string | null;
	today: string;
	language: string;
	firstDay: Weekday;
	onChoose: (day: string) => void;
	markers?: ReadonlyMap<string, MonthGridMarker>;
	showTodayButton?: boolean;
}

export interface MonthGrid {
	el: HTMLElement;
	options: MonthGridOptions;
	shown: Month;
	focusDay: string;
	/** Whether it shows the shown year's months in place of the days. */
	picking: boolean;
	/** Built once, since `language` never changes and building an `Intl.DateTimeFormat` is slow. */
	formats: { day: Intl.DateTimeFormat; month: Intl.DateTimeFormat; year: Intl.DateTimeFormat };
}

const ROWS = 6;
const COLUMNS = 7;
const MONTHS = 12;
const STEP_CLASS = 'princelists-month-grid-step';
const PREVIOUS_CLASS = 'princelists-month-grid-previous';
const NEXT_CLASS = 'princelists-month-grid-next';
const TODAY_BUTTON_CLASS = 'princelists-month-grid-today';
const TITLE_CLASS = 'princelists-month-grid-title';
const MONTHS_CLASS = 'princelists-month-grid-months';
const UNSHOWN_CLASS = 'princelists-month-grid-unshown';
const OUTSIDE_CLASS = 'princelists-month-grid-outside';
const GRID_KEYS: readonly string[] = [
	'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Shift+PageUp', 'Shift+PageDown',
];

// The grid keeps one header and six rows of seven cells for its life and rewrites them in place:
// removing a focused element blurs it (`replaceKeeping`), which closes the date selector.
export function buildMonthGrid(parent: HTMLElement, options: MonthGridOptions): MonthGrid {
	const { chosen, today, language, firstDay } = options;
	const focusDay = chosen ?? today;
	const el = parent.createDiv({ cls: 'princelists-month-grid' });
	el.toggleClass('princelists-is-mobile', Platform.isMobile);

	const header = el.createDiv({ cls: 'princelists-month-grid-header' });
	setIcon(header.createEl('button', { cls: [STEP_CLASS, PREVIOUS_CLASS], attr: { type: 'button', 'aria-label': 'Previous month' } }), 'chevron-left');
	header.createEl('button', { cls: TITLE_CLASS, attr: { type: 'button', 'aria-live': 'polite' } });
	if (options.showTodayButton) header.createEl('button', { cls: TODAY_BUTTON_CLASS, text: 'Today', attr: { type: 'button' } });
	setIcon(header.createEl('button', { cls: [STEP_CLASS, NEXT_CLASS], attr: { type: 'button', 'aria-label': 'Next month' } }), 'chevron-right');

	// The days and the months share one place, the larger one's size, so switching never resizes it.
	const pages = el.createDiv({ cls: 'princelists-month-grid-pages' });
	const table = pages.createEl('table', { attr: { role: 'grid' } });
	const weekdayRow = table.createEl('thead').createEl('tr');
	const short = new Intl.DateTimeFormat(language, { weekday: 'short', timeZone: 'UTC' });
	const long = new Intl.DateTimeFormat(language, { weekday: 'long', timeZone: 'UTC' });
	for (let column = 0; column < COLUMNS; column++) {
		// 2024-01-01 is a Monday, so 1 to 7 are the ISO weekdays.
		const sample = utcTime(2024, 0, (firstDay - 1 + column) % COLUMNS + 1);
		weekdayRow.createEl('th', { text: short.format(sample), attr: { abbr: long.format(sample) } });
	}
	const body = table.createEl('tbody');
	for (let row = 0; row < ROWS; row++) {
		const weekRow = body.createEl('tr');
		for (let column = 0; column < COLUMNS; column++) weekRow.createEl('td');
	}
	const months = pages.createDiv({ cls: MONTHS_CLASS });
	const shortMonth = new Intl.DateTimeFormat(language, { month: 'short', calendar: 'gregory', timeZone: 'UTC' });
	for (let monthIndex = 0; monthIndex < MONTHS; monthIndex++) {
		months.createEl('button', {
			cls: 'princelists-month-grid-month',
			text: shortMonth.format(utcTime(2024, monthIndex, 1)),
			attr: { type: 'button', 'data-month': monthIndex },
		});
	}

	const formats = {
		day: new Intl.DateTimeFormat(language, { dateStyle: 'full', calendar: 'gregory', timeZone: 'UTC' }),
		month: new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric', calendar: 'gregory', timeZone: 'UTC' }),
		year: new Intl.DateTimeFormat(language, { year: 'numeric', calendar: 'gregory', timeZone: 'UTC' }),
	};
	const grid: MonthGrid = { el, options: { ...options }, shown: monthOf(focusDay), focusDay, picking: false, formats };
	draw(grid);
	return grid;
}

/**
 * Redraws with `chosen`. Only when `chosen` differs from the last one does the focusable day become
 * `chosen`, or today once there is none, and the grid move to that day's month if it's outside the
 * shown one.
 */
export function showChosen(grid: MonthGrid, chosen: string | null): void {
	if (chosen !== grid.options.chosen) {
		const focusDay = chosen ?? grid.options.today;
		const month = monthOf(focusDay);
		if (month.year !== grid.shown.year || month.monthIndex !== grid.shown.monthIndex) grid.shown = month;
		grid.focusDay = focusDay;
		grid.picking = false;
	}
	grid.options.chosen = chosen;
	draw(grid);
}

/** Updates `today`, `chosen`, and/or `markers` without leaving the month the user paged to on clear. */
export function updateMonthGrid(
	grid: MonthGrid,
	update: { chosen?: string | null; today?: string; markers?: ReadonlyMap<string, MonthGridMarker> },
): void {
	if (update.today !== undefined) grid.options.today = update.today;
	if (update.markers !== undefined) grid.options.markers = update.markers;
	if (update.chosen !== undefined && update.chosen !== grid.options.chosen) {
		grid.options.chosen = update.chosen;
		if (update.chosen !== null) {
			const month = monthOf(update.chosen);
			if (month.year !== grid.shown.year || month.monthIndex !== grid.shown.monthIndex) grid.shown = month;
			grid.focusDay = update.chosen;
			grid.picking = false;
		}
	}
	draw(grid);
}

/**
 * Handles a click on ‹ or › (a month, or a year while picking), the title (switching between the
 * days and the months), a month (showing its days) or a day (focusing it, then calling `onChoose`);
 * returns whether `target` was on one.
 */
export function monthGridClick(grid: MonthGrid, target: HTMLElement): boolean {
	const stepButton = target.closest(`.${STEP_CLASS}`);
	if (stepButton) {
		const forward = stepButton.classList.contains(NEXT_CLASS);
		const month = stepMonth(grid.shown, (forward ? 1 : -1) * (grid.picking ? MONTHS : 1));
		if (month) {
			grid.shown = month;
			grid.focusDay = dayInMonth(grid.focusDay, month);
			draw(grid);
		}
		return true;
	}
	if (target.closest(`.${TODAY_BUTTON_CLASS}`)) {
		grid.shown = monthOf(grid.options.today);
		grid.focusDay = grid.options.today;
		grid.picking = false;
		draw(grid);
		return true;
	}
	if (target.closest(`.${TITLE_CLASS}`)) {
		grid.picking = !grid.picking;
		draw(grid);
		return true;
	}
	const monthIndex = target.closest<HTMLElement>('[data-month]')?.dataset.month;
	if (monthIndex !== undefined) {
		grid.shown = { year: grid.shown.year, monthIndex: Number(monthIndex) };
		grid.focusDay = dayInMonth(grid.focusDay, grid.shown);
		grid.picking = false;
		draw(grid);
		return true;
	}
	const day = target.closest<HTMLElement>('[data-day]')?.dataset.day;
	if (!day) return false;
	choose(grid, day);
	return true;
}

/** Handles a key on a day, calling `preventDefault` on it; returns whether it was one of `GridKey`, Enter or Space. */
export function monthGridKeyDown(grid: MonthGrid, evt: KeyboardEvent): boolean {
	const target = evt.targetNode;
	const day = target?.instanceOf(HTMLElement) ? target.closest<HTMLElement>('[data-day]')?.dataset.day : undefined;
	if (!day || evt.ctrlKey || evt.altKey || evt.metaKey) return false;
	if (evt.key === 'Enter' || evt.key === ' ') {
		evt.preventDefault();
		choose(grid, day);
		return true;
	}
	const key = evt.shiftKey && evt.key.startsWith('Page') ? `Shift+${evt.key}` : evt.key;
	if (!GRID_KEYS.includes(key)) return false;
	evt.preventDefault();
	grid.focusDay = moveDay(day, directed(grid, key as GridKey), grid.options.firstDay);
	grid.shown = monthOf(grid.focusDay);
	draw(grid);
	focusMonthGrid(grid);
	return true;
}

/** Focuses the grid's focus day, or its title while the month picker is open. */
export function focusMonthGrid(grid: MonthGrid, options?: FocusOptions): void {
	const target = grid.picking ? grid.el.querySelector<HTMLElement>(`.${TITLE_CLASS}`) : focusCell(grid);
	target?.focus(options);
}

function choose(grid: MonthGrid, day: string): void {
	grid.focusDay = day;
	grid.shown = monthOf(day);
	draw(grid);
	focusMonthGrid(grid);
	grid.options.onChoose(day);
}

// In a right-to-left page the arrows follow the screen, so Left is the next day.
function directed(grid: MonthGrid, key: GridKey): GridKey {
	if (grid.el.win.getComputedStyle(grid.el).direction !== 'rtl') return key;
	if (key === 'ArrowLeft') return 'ArrowRight';
	return key === 'ArrowRight' ? 'ArrowLeft' : key;
}

function inMonth(day: string, month: Month): boolean {
	const { year, monthIndex } = monthOf(day);
	return year === month.year && monthIndex === month.monthIndex;
}

function focusCell(grid: MonthGrid): HTMLElement | null {
	return grid.el.querySelector<HTMLElement>(`[data-day="${grid.focusDay}"]`);
}

function draw(grid: MonthGrid): void {
	const { chosen, today, firstDay } = grid.options;
	const shownTime = utcTime(grid.shown.year, grid.shown.monthIndex, 1);
	// The title is live: rewriting it unchanged could make a screen reader say the month again.
	const title = grid.el.querySelector<HTMLElement>(`.${TITLE_CLASS}`);
	const titleText = (grid.picking ? grid.formats.year : grid.formats.month).format(shownTime);
	if (title && title.textContent !== titleText) title.setText(titleText);
	title?.setAttr('aria-expanded', String(grid.picking));
	grid.el.querySelectorAll<HTMLElement>('[data-month]').forEach((button, monthIndex) => {
		button.setAttr('aria-label', grid.formats.month.format(utcTime(grid.shown.year, monthIndex, 1)));
		button.toggleClass('is-shown', monthIndex === grid.shown.monthIndex);
	});

	const weeks = monthWeeks(grid.shown, firstDay);
	const rows = Array.from(grid.el.querySelectorAll<HTMLElement>('tbody tr'));
	rows.forEach((row, index) => {
		Array.from(row.children).forEach((cell, column) => {
			const day = weeks[index]?.[column] ?? null;
			const marker = day ? grid.options.markers?.get(day) : undefined;
			const baseLabel = day ? grid.formats.day.format(utcOf(day)) : '';
			writeCell(cell as HTMLElement, day, {
				label: marker ? `${baseLabel}, ${dayCellCountLabel(marker.count)}` : baseLabel,
				focusable: day === grid.focusDay,
				chosen: day === chosen,
				today: day === today,
				outside: day !== null && !inMonth(day, grid.shown),
				marker,
			});
		});
	});

	const previous = grid.el.querySelector<HTMLElement>(`.${PREVIOUS_CLASS}`);
	const next = grid.el.querySelector<HTMLElement>(`.${NEXT_CLASS}`);
	const todayButton = grid.el.querySelector<HTMLElement>(`.${TODAY_BUTTON_CLASS}`);
	const todayMonth = monthOf(today);
	const hideToday = !grid.picking && grid.shown.year === todayMonth.year && grid.shown.monthIndex === todayMonth.monthIndex;
	const step = grid.picking ? MONTHS : 1;
	const hidePrevious = stepMonth(grid.shown, -step) === null;
	const hideNext = stepMonth(grid.shown, step) === null;
	previous?.setAttr('aria-label', grid.picking ? 'Previous year' : 'Previous month');
	next?.setAttr('aria-label', grid.picking ? 'Next year' : 'Next month');

	const table = grid.el.querySelector('table');
	const months = grid.el.querySelector(`.${MONTHS_CLASS}`);
	const [shownPage, hiddenPage] = grid.picking ? [months, table] : [table, months];
	shownPage?.toggleClass(UNSHOWN_CLASS, false);
	// Hiding what holds focus blurs it, so focus moves first: to the focus day, or the title while picking.
	const active = grid.el.ownerDocument.activeElement;
	const focused = focusCell(grid);
	const onOtherDay = active !== null && active !== focused && rows.some((row) => row.contains(active));
	const losing = onOtherDay || hiddenPage?.contains(active) || (hidePrevious && previous?.contains(active)) || (hideNext && next?.contains(active)) || (hideToday && todayButton?.contains(active));
	if (losing) (grid.picking ? title : focused)?.focus();
	hiddenPage?.toggleClass(UNSHOWN_CLASS, true);
	if (previous) previous.hidden = hidePrevious;
	if (next) next.hidden = hideNext;
	if (todayButton) todayButton.hidden = hideToday;
}

interface CellState {
	label: string;
	focusable: boolean;
	chosen: boolean;
	today: boolean;
	outside: boolean;
	marker: MonthGridMarker | undefined;
}

const CELL_ATTRIBUTES = ['role', 'data-day', 'aria-label', 'aria-selected', 'aria-current'];

function writeCell(cell: HTMLElement, day: string | null, state: CellState): void {
	cell.setText(day ? String(Number(day.slice(-2))) : '');
	for (const name of CELL_ATTRIBUTES) cell.removeAttribute(name);
	// A cell keeps a tabindex for its life: one that loses it while focused is blurred.
	cell.setAttr('tabindex', state.focusable ? '0' : '-1');
	cell.toggleClass('is-today', state.today);
	cell.toggleClass(OUTSIDE_CLASS, state.outside);
	if (!day) return;
	cell.setAttr('role', 'gridcell');
	cell.setAttr('data-day', day);
	cell.setAttr('aria-label', state.label);
	if (state.chosen) cell.setAttr('aria-selected', 'true');
	if (state.today) cell.setAttr('aria-current', 'date');
	if (state.marker) {
		const cls = ['princelists-month-grid-dot'];
		if (!state.marker.hasOpen) cls.push('princelists-month-grid-dot-done');
		else if (state.marker.color !== 'none') cls.push(`princelists-month-grid-dot-${state.marker.color}`);
		cell.createSpan({ cls, attr: { 'aria-hidden': 'true' } });
	}
}
