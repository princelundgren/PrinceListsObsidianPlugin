import { utcOf, utcTime } from './when';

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
const TIME_STEP_MINUTES = 15;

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

/** The month's days in rows of 7 starting on `firstDay`, with null where a row's day is in another month. */
export function monthWeeks(month: Month, firstDay: Weekday): (string | null)[][] {
	const leading = (isoWeekday(utcTime(month.year, month.monthIndex, 1)) - firstDay + 7) % 7;
	const length = new Date(utcTime(month.year, month.monthIndex + 1, 0)).getUTCDate();
	const cells: (string | null)[] = Array.from({ length: leading }, () => null);
	for (let date = 1; date <= length; date++) cells.push(formatDay(utcTime(month.year, month.monthIndex, date)));
	while (cells.length % 7 !== 0) cells.push(null);
	const weeks: (string | null)[][] = [];
	for (let start = 0; start < cells.length; start += 7) weeks.push(cells.slice(start, start + 7));
	return weeks;
}

/** The day a grid key moves to; a move outside years 1 to 9999 stays on `day`. */
export function moveDay(day: string, key: GridKey, firstDay: Weekday): string {
	const time = utcOf(day);
	const date = new Date(time);
	const [year, monthIndex, dayOfMonth] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()];
	const byDays = (days: number) => utcTime(year, monthIndex, dayOfMonth + days);
	const byMonths = (months: number) => {
		const target = stepMonth({ year, monthIndex }, months);
		if (!target) return NaN;
		const last = new Date(utcTime(target.year, target.monthIndex + 1, 0)).getUTCDate();
		return utcTime(target.year, target.monthIndex, Math.min(dayOfMonth, last));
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

/** Every 15 minutes of a day as HH:MM, with `time` placed among them when it is not on a step. */
export function timeChoices(time: string | null): string[] {
	const steps: string[] = [];
	for (let minutes = 0; minutes < 24 * 60; minutes += TIME_STEP_MINUTES) {
		steps.push(`${pad(Math.floor(minutes / 60), 2)}:${pad(minutes % 60, 2)}`);
	}
	if (time === null || steps.includes(time)) return steps;
	return [...steps, time].sort();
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
