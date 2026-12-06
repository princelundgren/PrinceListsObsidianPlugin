import { getLanguage, setTooltip } from 'obsidian';
import { firstWeekday, type MonthGridMarker } from '../core/month-grid';
import { dayLabel } from '../core/when';
import { targetOf } from './dom';
import { NO_MATCH_CLASS, NO_MATCH_HINT } from './filter';
import { buildMonthGrid, focusMonthGrid, monthGridClick, monthGridKeyDown, updateMonthGrid, type MonthGrid } from './month-grid';
import { HEADING_CLASS } from './render-list';
import type { ScheduleView } from './schedule-view';

export const CALENDAR_BUTTON_CLASS = 'princelists-calendar-button';
export const CLEAR_DAY_BUTTON_CLASS = 'princelists-schedule-clear-day';
export const EMPTY_DAY_HINT = 'No items on this day.';

export function syncCalendarButton(button: HTMLElement, open: boolean): void {
	button.toggleClass('princelists-calendar-open', open);
	button.setAttribute('aria-pressed', String(open));
	setTooltip(button, open ? 'Hide calendar' : 'Show calendar');
}

export interface CalendarDrawState {
	today: string;
	selectedDay: string | null;
	markers: ReadonlyMap<string, MonthGridMarker>;
	onChoose: (day: string) => void;
}

/** Unmounts the Schedule's month grid when the calendar is hidden. */
export function removeScheduleCalendar(slot: HTMLElement, current: MonthGrid | null): null {
	if (current) slot.empty();
	return null;
}

/** Keeps the Schedule's month grid mounted and current while open. */
export function syncScheduleCalendar(
	slot: HTMLElement,
	current: MonthGrid | null,
	state: CalendarDrawState,
): MonthGrid {
	if (current) {
		current.options.onChoose = state.onChoose;
		updateMonthGrid(current, { chosen: state.selectedDay, today: state.today, markers: state.markers });
		return current;
	}
	const language = getLanguage();
	const grid = buildMonthGrid(slot, {
		chosen: state.selectedDay,
		today: state.today,
		language,
		firstDay: firstWeekday(language),
		onChoose: state.onChoose,
		markers: state.markers,
		showTodayButton: true,
	});
	grid.el.addClass('princelists-schedule-calendar');
	return grid;
}

/** Heading for a selected calendar day with a button to clear the day filter. */
export function buildSelectedDayHeader(parent: HTMLElement, day: string, today: string): void {
	const row = parent.createDiv({ cls: 'princelists-schedule-day-header' });
	row.createDiv({ cls: HEADING_CLASS, text: dayLabel(day, today, getLanguage()), attr: { role: 'heading', 'aria-level': 2 } });
	row.createEl('button', { cls: CLEAR_DAY_BUTTON_CLASS, text: 'Show all', attr: { type: 'button' } });
}

/** Draws the selected day's heading and either its empty/no-match hint or its rows via `drawItems`. */
export function drawSelectedDay(
	parent: HTMLElement,
	day: string,
	today: string,
	hasItems: boolean,
	filteredOut: boolean,
	drawItems: () => void,
): void {
	buildSelectedDayHeader(parent, day, today);
	if (!hasItems) {
		parent.createDiv({ cls: filteredOut ? NO_MATCH_CLASS : 'princelists-schedule-empty', text: filteredOut ? NO_MATCH_HINT : EMPTY_DAY_HINT });
		return;
	}
	drawItems();
}

/** Handles clicks on the calendar toggle, the Show all button, and inside the month grid. */
export function handleScheduleCalendarClick(view: ScheduleView, target: HTMLElement): boolean {
	if (target.closest(`.${CALENDAR_BUTTON_CLASS}`)) {
		const next = !view.layout.showCalendar();
		if (!next) view.selectedDay = null;
		view.layout.setShowCalendar(next);
		return true;
	}
	const clearButton = target.closest(`.${CLEAR_DAY_BUTTON_CLASS}`);
	if (clearButton) {
		const restoreFocus = clearButton.contains(clearButton.ownerDocument.activeElement);
		view.selectedDay = null;
		view.draw();
		if (restoreFocus && view.calendarGrid) focusMonthGrid(view.calendarGrid);
		return true;
	}
	return view.calendarGrid !== null && monthGridClick(view.calendarGrid, target);
}

/** Handles month-grid keyboard navigation and Escape to clear a selected day when Find is closed. */
export function handleScheduleCalendarKeyDown(view: ScheduleView, evt: KeyboardEvent): void {
	const target = targetOf(evt);
	if (view.calendarGrid && target && view.calendarGrid.el.contains(target) && monthGridKeyDown(view.calendarGrid, evt)) return;
	if (evt.key === 'Escape' && !evt.defaultPrevented && view.filter === null && view.selectedDay !== null && !target?.closest('input, textarea')) {
		const active = view.calendarGrid?.el.ownerDocument.activeElement;
		evt.preventDefault();
		view.selectedDay = null;
		view.draw();
		if (active && !active.isConnected && view.calendarGrid) focusMonthGrid(view.calendarGrid);
	}
}
