import { dayColor, type DayColors } from './day-color';
import { isFiltered } from './display';
import type { MonthGridMarker } from './month-grid';
import { inScheduleOrder, type ScheduledItem, type ScheduleFilter } from './schedule';
import { daysFrom, utcOf } from './when';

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

/** Localized date including the weekday and year (for example, "Sun, 6 Dec 2026" or "Sun, Dec 6, 2026"). */
export function fullDayLabel(day: string, language: string): string {
	return new Intl.DateTimeFormat(language, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(utcOf(day));
}

/** Heading text for a selected calendar day: Today/Tomorrow/Yesterday, or the localized date with year. */
export function selectedDayLabel(day: string, today: string, language: string): string {
	const days = daysFrom(today, day);
	if (days === 0) return 'Today';
	if (days === 1) return 'Tomorrow';
	if (days === -1) return 'Yesterday';
	return fullDayLabel(day, language);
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
