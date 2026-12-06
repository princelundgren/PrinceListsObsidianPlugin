import { getLanguage, setTooltip } from 'obsidian';
import { firstWeekday, type MonthGridMarker } from '../core/month-grid';
import { dayLabel } from '../core/when';
import { targetOf } from './dom';
import { buildMonthGrid, monthGridClick, monthGridKeyDown, updateMonthGrid, type MonthGrid } from './month-grid';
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

/** Keeps the Schedule's month grid mounted and current while `open`, and removes it when hidden. */
export function syncScheduleCalendar(
	slot: HTMLElement,
	current: MonthGrid | null,
	open: boolean,
	state: CalendarDrawState,
): MonthGrid | null {
	if (!open) {
		if (current) slot.empty();
		return null;
	}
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

/** Handles clicks on the calendar toggle, the Show all button, and inside the month grid. */
export function handleScheduleCalendarClick(view: ScheduleView, target: HTMLElement): boolean {
	if (target.closest(`.${CALENDAR_BUTTON_CLASS}`)) {
		const next = !view.layout.showCalendar();
		if (!next) view.selectedDay = null;
		view.layout.setShowCalendar(next);
		return true;
	}
	if (target.closest(`.${CLEAR_DAY_BUTTON_CLASS}`)) {
		view.selectedDay = null;
		view.draw();
		return true;
	}
	return view.calendarGrid !== null && monthGridClick(view.calendarGrid, target);
}

/** Handles month-grid keyboard navigation and Escape to clear a selected day when Find is closed. */
export function handleScheduleCalendarKeyDown(view: ScheduleView, evt: KeyboardEvent): void {
	if (view.calendarGrid && monthGridKeyDown(view.calendarGrid, evt)) return;
	if (evt.key === 'Escape' && !evt.defaultPrevented && view.filter === null && view.selectedDay !== null && !targetOf(evt)?.closest('input, textarea')) {
		evt.preventDefault();
		view.selectedDay = null;
		view.draw();
	}
}
