import { Platform, setIcon } from 'obsidian';
import { moveDay, monthOf, monthWeeks, stepMonth, type GridKey, type Month, type Weekday } from '../core/month-grid';
import { utcOf, utcTime } from '../core/when';

export interface MonthGridOptions {
	chosen: string | null;
	today: string;
	language: string;
	firstDay: Weekday;
	onChoose: (day: string) => void;
}

export interface MonthGrid {
	el: HTMLElement;
	options: MonthGridOptions;
	shown: Month;
	focusDay: string;
}

const ROWS = 6;
const COLUMNS = 7;
const STEP_CLASS = 'princelists-month-grid-step';
const PREVIOUS_CLASS = 'princelists-month-grid-previous';
const NEXT_CLASS = 'princelists-month-grid-next';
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
	header.createSpan({ cls: 'princelists-month-grid-title', attr: { 'aria-live': 'polite' } });
	setIcon(header.createEl('button', { cls: [STEP_CLASS, NEXT_CLASS], attr: { type: 'button', 'aria-label': 'Next month' } }), 'chevron-right');

	const table = el.createEl('table', { attr: { role: 'grid' } });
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

	const grid: MonthGrid = { el, options: { ...options }, shown: monthOf(focusDay), focusDay };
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
	}
	grid.options.chosen = chosen;
	draw(grid);
}

/** Handles a click on ‹, › or a day (focusing the day, then calling `onChoose`); returns whether `target` was on one. */
export function monthGridClick(grid: MonthGrid, target: HTMLElement): boolean {
	const stepButton = target.closest(`.${STEP_CLASS}`);
	if (stepButton) {
		const forward = stepButton.classList.contains(NEXT_CLASS);
		const month = stepMonth(grid.shown, forward ? 1 : -1);
		if (month) {
			grid.shown = month;
			grid.focusDay = moveDay(grid.focusDay, forward ? 'PageDown' : 'PageUp', grid.options.firstDay);
			draw(grid);
		}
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

/** Focuses the grid's focus day, with `options` as for `HTMLElement.focus`. */
export function focusMonthGrid(grid: MonthGrid, options?: FocusOptions): void {
	focusCell(grid)?.focus(options);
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
	const { chosen, today, language, firstDay } = grid.options;
	const dayFormat = new Intl.DateTimeFormat(language, { dateStyle: 'full', timeZone: 'UTC' });
	const monthFormat = new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric', timeZone: 'UTC' });
	grid.el.querySelector('.princelists-month-grid-title')?.setText(monthFormat.format(utcTime(grid.shown.year, grid.shown.monthIndex, 1)));

	const weeks = monthWeeks(grid.shown, firstDay);
	const rows = Array.from(grid.el.querySelectorAll<HTMLElement>('tbody tr'));
	rows.forEach((row, index) => {
		Array.from(row.children).forEach((cell, column) => {
			const day = weeks[index]?.[column] ?? null;
			writeCell(cell as HTMLElement, day, {
				label: day ? dayFormat.format(utcOf(day)) : '',
				focusable: day === grid.focusDay,
				chosen: day === chosen,
				today: day === today,
				outside: day !== null && !inMonth(day, grid.shown),
			});
		});
	});

	const previous = grid.el.querySelector<HTMLElement>(`.${PREVIOUS_CLASS}`);
	const next = grid.el.querySelector<HTMLElement>(`.${NEXT_CLASS}`);
	const hidePrevious = stepMonth(grid.shown, -1) === null;
	const hideNext = stepMonth(grid.shown, 1) === null;
	// Hiding what holds focus blurs it, so focus moves first.
	const active = grid.el.ownerDocument.activeElement;
	const focused = focusCell(grid);
	const onOtherDay = active !== null && active !== focused && rows.some((row) => row.contains(active));
	if (onOtherDay || (hidePrevious && previous?.contains(active)) || (hideNext && next?.contains(active))) focused?.focus();
	if (previous) previous.hidden = hidePrevious;
	if (next) next.hidden = hideNext;
}

interface CellState {
	label: string;
	focusable: boolean;
	chosen: boolean;
	today: boolean;
	outside: boolean;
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
}
