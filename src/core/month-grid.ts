import type { ThemeColor } from './theme-color';
import { utcOf, utcTime } from './when';

export interface MonthGridMarker {
	readonly count: number;
	readonly hasOpen: boolean;
	readonly color: ThemeColor;
}

/** Spoken count appended to a calendar day's `aria-label`. */
export function dayCellCountLabel(count: number): string {
	return count === 1 ? '1 item' : `${count} items`;
}

/** ISO weekday: 1 is Monday, 7 is Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface Month {
	year: number;
	/** 0 to 11. */
	monthIndex: number;
}

export type GridKey =
	| 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
	| 'Home' | 'End' | 'PageUp' | 'PageDown' | 'Shift+PageUp' | 'Shift+PageDown';

const FIRST_YEAR = 1;
const LAST_YEAR = 9999;
/** Enough for any month, so the grid is one height in every month. */
const WEEKS = 6;

interface WeekInfo { firstDay: number }
// `lib` is ES2021, which types neither accessor.
type LocaleWithWeekInfo = Intl.Locale & { getWeekInfo?: () => WeekInfo; weekInfo?: WeekInfo };

/** The weekday a week starts on in a language tag's region; Monday when the tag has no region or is invalid. */
export function firstWeekday(tag: string): Weekday {
	let locale: LocaleWithWeekInfo;
	try {
		locale = new Intl.Locale(tag);
	} catch (error) {
		if (error instanceof RangeError) return 1;
		throw error;
	}
	if (!locale.region) return 1;
	const firstDay = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay;
	return firstDay !== undefined && firstDay >= 1 && firstDay <= 7 ? firstDay as Weekday : 1;
}

export function monthOf(day: string): Month {
	const date = new Date(utcOf(day));
	return { year: date.getUTCFullYear(), monthIndex: date.getUTCMonth() };
}

/** The month `by` months away, or null outside years 1 to 9999. */
export function stepMonth(month: Month, by: number): Month | null {
	const index = month.year * 12 + month.monthIndex + by;
	const year = Math.floor(index / 12);
	if (year < FIRST_YEAR || year > LAST_YEAR) return null;
	return { year, monthIndex: index - year * 12 };
}

/**
 * Six rows of 7 days starting on `firstDay`: the month's days, and the last and next months' days
 * around them, with null for a day before year 1 or after year 9999.
 */
export function monthWeeks(month: Month, firstDay: Weekday): (string | null)[][] {
	const leading = (isoWeekday(utcTime(month.year, month.monthIndex, 1)) - firstDay + 7) % 7;
	const weeks: (string | null)[][] = [];
	for (let week = 0; week < WEEKS; week++) {
		weeks.push(Array.from({ length: 7 }, (_, weekday) => {
			const time = utcTime(month.year, month.monthIndex, 1 - leading + week * 7 + weekday);
			const year = new Date(time).getUTCFullYear();
			return year >= FIRST_YEAR && year <= LAST_YEAR ? formatDay(time) : null;
		}));
	}
	return weeks;
}

/** `day`'s day of the month in `month`, or the month's last day when it's shorter. */
export function dayInMonth(day: string, month: Month): string {
	const last = new Date(utcTime(month.year, month.monthIndex + 1, 0)).getUTCDate();
	return formatDay(utcTime(month.year, month.monthIndex, Math.min(new Date(utcOf(day)).getUTCDate(), last)));
}

/** The day a grid key moves to; a move outside years 1 to 9999 stays on `day`. */
export function moveDay(day: string, key: GridKey, firstDay: Weekday): string {
	const time = utcOf(day);
	const date = new Date(time);
	const [year, monthIndex, dayOfMonth] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()];
	const byDays = (days: number) => utcTime(year, monthIndex, dayOfMonth + days);
	const byMonths = (months: number) => {
		const target = stepMonth({ year, monthIndex }, months);
		return target ? utcOf(dayInMonth(day, target)) : NaN;
	};
	const sinceWeekStart = (isoWeekday(time) - firstDay + 7) % 7;
	const moved = {
		ArrowLeft: () => byDays(-1),
		ArrowRight: () => byDays(1),
		ArrowUp: () => byDays(-7),
		ArrowDown: () => byDays(7),
		Home: () => byDays(-sinceWeekStart),
		End: () => byDays(6 - sinceWeekStart),
		PageUp: () => byMonths(-1),
		PageDown: () => byMonths(1),
		'Shift+PageUp': () => byMonths(-12),
		'Shift+PageDown': () => byMonths(12),
	}[key]();
	const result = new Date(moved).getUTCFullYear();
	return result >= FIRST_YEAR && result <= LAST_YEAR ? formatDay(moved) : day;
}

function isoWeekday(time: number): number {
	return new Date(time).getUTCDay() || 7;
}

function formatDay(time: number): string {
	const date = new Date(time);
	return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`;
}

function pad(value: number, length: number): string {
	return String(value).padStart(length, '0');
}
