import type { ItemRow, ListRow } from './display';
import { timeOf } from './reminder';

/** View-only sort order for items in a list; `'none'` keeps file order. */
export type ListSort = 'none' | 'date' | 'starred' | 'alpha' | 'unticked';

/**
 * Returns `rows` with each contiguous run of items sorted by `sort`, leaving text and untouched
 * blocks in place. Every sort is stable, so ties keep their file order. `defaultReminderTime`
 * places date-only reminders when breaking same-day ties in `'date'` mode.
 */
export function sortSectionRows(rows: readonly ListRow[], sort: ListSort, defaultReminderTime: string): ListRow[] {
	if (sort === 'none' || rows.length < 2) return [...rows];
	const compare = comparatorFor(sort, defaultReminderTime);
	const result: ListRow[] = [];
	let run: ItemRow[] = [];
	const flush = (): void => {
		if (run.length === 0) return;
		if (run.length > 1) run.sort(compare);
		result.push(...run);
		run = [];
	};
	for (const row of rows) {
		if (row.kind === 'item') {
			run.push(row);
		} else {
			flush();
			result.push(row);
		}
	}
	flush();
	return result;
}

function comparatorFor(sort: Exclude<ListSort, 'none'>, defaultReminderTime: string): (a: ItemRow, b: ItemRow) => number {
	switch (sort) {
		case 'date':
			return (a, b) => compareByDate(a, b, defaultReminderTime);
		case 'starred':
			return (a, b) => Number(b.starred) - Number(a.starred);
		case 'alpha':
			return (a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase());
		case 'unticked':
			return (a, b) => Number(a.done) - Number(b.done);
	}
}

function compareByDate(a: ItemRow, b: ItemRow, defaultReminderTime: string): number {
	if (a.when === null) return b.when === null ? 0 : 1;
	if (b.when === null) return -1;
	const byDay = a.when.localeCompare(b.when);
	if (byDay !== 0) return byDay;
	const timeA = a.reminder?.day === a.when ? timeOf(a.reminder, defaultReminderTime) : null;
	const timeB = b.reminder?.day === b.when ? timeOf(b.reminder, defaultReminderTime) : null;
	if (timeA === null) return timeB === null ? 0 : 1;
	if (timeB === null) return -1;
	return timeA.localeCompare(timeB);
}
