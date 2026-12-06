import { dayColor, type DayColors } from './day-color';
import { isFiltered } from './display';
import { filterScheduleItems, inScheduleOrder, type ScheduledItem, type ScheduleFilter } from './schedule';
import type { ThemeColor } from './theme-color';

/** Whether the Schedule shows its calendar before anyone toggles it. */
export const DEFAULT_SHOW_CALENDAR = false;

/** A stored "show Schedule calendar" as true or false: the default when it is neither. */
export function showCalendarOf(stored: unknown): boolean {
	return typeof stored === 'boolean' ? stored : DEFAULT_SHOW_CALENDAR;
}

export interface CalendarDayMarker {
	readonly count: number;
	readonly hasOpen: boolean;
	readonly color: ThemeColor;
}

/**
 * Per-day markers for the Schedule calendar: only items that pass `filter` count, colored with
 * `colors` when a day has at least one open item and `'none'` when all of its items are done.
 */
export function calendarDayMarkers(
	items: readonly ScheduledItem[],
	today: string,
	filter: ScheduleFilter,
	colors: DayColors,
): Map<string, CalendarDayMarker> {
	const counts = new Map<string, { count: number; hasOpen: boolean }>();
	for (const item of filterScheduleItems(items, filter)) {
		const entry = counts.get(item.day);
		if (entry) {
			entry.count++;
			if (!item.done) entry.hasOpen = true;
		} else {
			counts.set(item.day, { count: 1, hasOpen: !item.done });
		}
	}
	const markers = new Map<string, CalendarDayMarker>();
	for (const [day, { count, hasOpen }] of counts) {
		markers.set(day, { count, hasOpen, color: hasOpen ? dayColor(day, today, false, colors) : 'none' });
	}
	return markers;
}

/** Items on `day` that pass `filter`, in Schedule order. */
export function itemsForDay(
	items: readonly ScheduledItem[],
	day: string,
	filter: ScheduleFilter,
	defaultTime: string,
): ScheduledItem[] {
	const onDay = items.filter((item) => item.day === day);
	return inScheduleOrder(filterScheduleItems(onDay, filter), defaultTime);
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

/** Spoken count appended to a calendar day's `aria-label`. */
export function dayCellCountLabel(count: number): string {
	return count === 1 ? '1 item' : `${count} items`;
}
