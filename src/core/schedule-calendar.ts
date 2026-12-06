import { dayColor, type DayColors } from './day-color';
import { isFiltered } from './display';
import type { MonthGridMarker } from './month-grid';
import { inScheduleOrder, type ScheduledItem, type ScheduleFilter } from './schedule';

export { dayCellCountLabel, type MonthGridMarker as CalendarDayMarker } from './month-grid';

/** Whether the Schedule shows its calendar before anyone toggles it. */
export const DEFAULT_SHOW_CALENDAR = false;

/** A stored "show Schedule calendar" as true or false: the default when it is neither. */
export function showCalendarOf(stored: unknown): boolean {
	return typeof stored === 'boolean' ? stored : DEFAULT_SHOW_CALENDAR;
}

/**
 * Per-day markers for the Schedule calendar from already-filtered `items`, colored with `colors`
 * when a day has at least one open item and `'none'` when all of its items are done.
 */
export function calendarDayMarkers(
	items: readonly ScheduledItem[],
	today: string,
	colors: DayColors,
): Map<string, MonthGridMarker> {
	const counts = new Map<string, { count: number; hasOpen: boolean }>();
	for (const item of items) {
		const entry = counts.get(item.day);
		if (entry) {
			entry.count++;
			if (!item.done) entry.hasOpen = true;
		} else {
			counts.set(item.day, { count: 1, hasOpen: !item.done });
		}
	}
	const markers = new Map<string, MonthGridMarker>();
	for (const [day, { count, hasOpen }] of counts) {
		markers.set(day, { count, hasOpen, color: hasOpen ? dayColor(day, today, false, colors) : 'none' });
	}
	return markers;
}

/** Already-filtered items on `day`, in Schedule order. */
export function itemsForDay(
	items: readonly ScheduledItem[],
	day: string,
	defaultTime: string,
): ScheduledItem[] {
	return inScheduleOrder(items.filter((item) => item.day === day), defaultTime);
}

/** Whether `filter` hid every item on `day` (as opposed to `day` having no items at all). */
export function dayFindsNothing(
	items: readonly ScheduledItem[],
	day: string,
	matched: readonly ScheduledItem[],
	filter: ScheduleFilter,
): boolean {
	return isFiltered(filter) && matched.length === 0 && items.some((item) => item.day === day);
}
