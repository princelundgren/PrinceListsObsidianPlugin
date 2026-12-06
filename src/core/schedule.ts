import { isArchived } from './archive';
import { isFiltered, listInheritedTags, timelessItemRow, whenMatches, type Find } from './display';
import { getItemNotes } from './edit-items';
import { carriedTags, inheritedFor } from './inherited-tags';
import { splitLines } from './lines';
import { parseList } from './parse';
import { reminderText, timeOf, type Reminder } from './reminder';
import { backDay } from './repeat-line';
import { meetsLitTags, stripTags, type LitTags } from './tags';
import { daysFrom } from './when';

export interface ScheduledItem {
	listPath: string;
	listName: string;
	titleLine: number;
	/** The title line's text. */
	line: string;
	title: string;
	starred: boolean;
	/** The item's tags without their `#`: the title's, then the tail's. */
	tags: string[];
	/** The tail's tags. */
	tailTags: string[];
	/** The tags the item counts in the tag filter: its own, then its section's inherited ones. */
	carried: string[];
	/** The item has a `🔁` field: open, or, once `unarchived` reads it, done and coming back. */
	repeats: boolean;
	/** The item's `⏰` field. */
	reminder: Reminder | null;
	done: boolean;
	day: string;
	/** The item's place in its list. */
	order: number;
	notes: string;
}

export type ScheduleGroup = 'overdue' | 'today' | 'upcoming';

const GROUP_ORDER: readonly ScheduleGroup[] = ['overdue', 'today', 'upcoming'];

// Items with a When, done ones included: whether one is archived depends on when it's drawn.
export function datedItems(text: string, contentStart: number, list: { path: string; name: string; tags?: readonly string[] }): ScheduledItem[] {
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const inherited = listInheritedTags(lines, model, list.tags ?? []);
	const items = model.sections.flatMap((section) => section.items);
	const scheduled: ScheduledItem[] = [];
	items.forEach((item, order) => {
		const { titleLine } = item;
		const line = lines[titleLine]?.text ?? '';
		const row = timelessItemRow(line, titleLine);
		if (row.when === null) return;
		const { title, starred, done, when: day, tags, tailTags, repeats, reminder } = row;
		scheduled.push({ listPath: list.path, listName: list.name, titleLine, line, title, starred, tags, carried: carriedTags(tags, inheritedFor(model, inherited, titleLine)), tailTags, repeats, reminder, done, day, order, notes: getItemNotes(lines, item) });
	});
	return scheduled;
}

/** The items that are open, or done and not yet archived at `now` with `archiveDelayMs`, a done one repeating when it comes back. */
export function unarchived(items: readonly ScheduledItem[], now: Date, archiveDelayMs: number): ScheduledItem[] {
	return items
		.filter((item) => !(item.done && isArchived(item.line, now, archiveDelayMs)))
		.map((item) => (item.done ? { ...item, repeats: backDay(item.line, now) !== null } : item));
}

/** Whether `find` finds the item: every word somewhere in its title, notes and list's name, or its day or reminder as exact text. */
export function matchesSchedule(item: ScheduledItem, find: Find): boolean {
	return find.matches([item.title, item.notes, item.listName].join('\n')) || whenMatches(item.day, find) || whenMatches(item.reminder && reminderText(item.reminder), find);
}

export function scheduleGroup(day: string, today: string): ScheduleGroup {
	const days = daysFrom(today, day);
	if (days < 0) return 'overdue';
	if (days === 0) return 'today';
	return 'upcoming';
}

// Within a day, the items whose reminder is on that day come first, by time; the rest follow in list order.
export function inScheduleOrder(items: readonly ScheduledItem[], defaultTime: string): ScheduledItem[] {
	const timeOnDay = ({ reminder, day }: ScheduledItem) => (reminder?.day === day ? timeOf(reminder, defaultTime) : null);
	return [...items].sort((a, b) => {
		const [timeA, timeB] = [timeOnDay(a), timeOnDay(b)];
		const byTime = timeA === null ? (timeB === null ? 0 : 1) : timeB === null ? -1 : timeA.localeCompare(timeB);
		return a.day.localeCompare(b.day) || byTime || a.listName.localeCompare(b.listName) || a.order - b.order;
	});
}

/** `items` as the Schedule's groups, each in order; `defaultTime` places a date-only reminder. */
export function groupSchedule(items: readonly ScheduledItem[], today: string, defaultTime: string): { group: ScheduleGroup; items: ScheduledItem[] }[] {
	const sorted = inScheduleOrder(items, defaultTime);
	return GROUP_ORDER.map((group) => ({ group, items: sorted.filter((item) => scheduleGroup(item.day, today) === group) })).filter(
		({ items }) => items.length > 0,
	);
}

/** The folder path of the list at `listPath`, empty at the vault's root. */
export function listFolder(listPath: string): string {
	return listPath.slice(0, Math.max(listPath.lastIndexOf('/'), 0));
}

/** Whether the Schedule groups by list before anyone switches it. */
export const DEFAULT_GROUP_BY_LIST = true;

/** A stored "groups by list" as true or false: the default when it is neither. */
export function groupByListOf(stored: unknown): boolean {
	return typeof stored === 'boolean' ? stored : DEFAULT_GROUP_BY_LIST;
}

export interface ListGroup {
	listPath: string;
	listName: string;
	/** The list's folder path, empty at the vault's root. */
	folder: string;
	items: ScheduledItem[];
}

/**
 * `items`, in the Schedule's order, split by list: the lists by name, and each
 * list's items in the order `items` has them.
 */
export function byList(items: readonly ScheduledItem[]): ListGroup[] {
	const lists = new Map<string, ListGroup>();
	for (const item of items) {
		const list = lists.get(item.listPath);
		if (list) list.items.push(item);
		else lists.set(item.listPath, { listPath: item.listPath, listName: item.listName, folder: listFolder(item.listPath), items: [item] });
	}
	return [...lists.values()].sort((a, b) => a.listName.localeCompare(b.listName) || a.listPath.localeCompare(b.listPath));
}

export interface ScheduleFilter {
	/** What Cmd+F's field finds, or null while it holds nothing. */
	find: Find | null;
	/** "Show starred only": hides every item that isn't starred. */
	starredOnly: boolean;
	/** What the tag strip has lit. */
	lit: LitTags;
}

export interface ShownGroup {
	group: ScheduleGroup;
	/** The heading's arrow shows it collapsed, whether or not a filter shows items under it. */
	collapsed: boolean;
	/** Total matching items in this group, even while collapsed. */
	count: number;
	items: ScheduledItem[];
}

/** Whether a filter is on and `groups`, shownSchedule's of `items` for `filter`, hold none of them. */
export function scheduleFindsNothing(items: readonly ScheduledItem[], groups: readonly ShownGroup[], filter: ScheduleFilter): boolean {
	return isFiltered(filter) && items.length > 0 && groups.every((group) => group.items.length === 0);
}

/** `items` that pass `filter` (Find, "Show starred only", and lit tags). */
export function filterScheduleItems(items: readonly ScheduledItem[], filter: ScheduleFilter): ScheduledItem[] {
	const { find, starredOnly, lit } = filter;
	return items.filter((item) => (!starredOnly || item.starred) && meetsLitTags(item.carried, lit) && (find === null || matchesSchedule(item, find)));
}

/**
 * Already-filtered items grouped into Overdue, Today and Upcoming, respecting collapsed headings
 * unless filtering. While unfiltered and at least one item exists, Today and Upcoming always show
 * while Overdue hides when empty.
 */
export function shownScheduleGroups(
	filtered: readonly ScheduledItem[],
	today: string,
	filtering: boolean,
	collapsed: ReadonlySet<ScheduleGroup>,
	defaultTime: string,
): ShownGroup[] {
	if (filtered.length === 0) return [];
	const byGroup = new Map(groupSchedule(filtered, today, defaultTime).map(({ group, items }) => [group, items]));
	const groups: ShownGroup[] = [];
	for (const group of GROUP_ORDER) {
		const matches = byGroup.get(group) ?? [];
		if (matches.length === 0 && (filtering || group === 'overdue')) continue;
		const isCollapsed = collapsed.has(group);
		groups.push({ group, collapsed: isCollapsed, count: matches.length, items: isCollapsed && !filtering ? [] : matches });
	}
	return groups;
}

/**
 * The Schedule's groups as drawn: while unfiltered and at least one item exists, Today and
 * Upcoming always show and Overdue hides when empty; while filtering, only matching items and
 * non-empty groups show. A collapsed group has no items under it unless a filter is active.
 */
export function shownSchedule(items: readonly ScheduledItem[], today: string, filter: ScheduleFilter, collapsed: ReadonlySet<ScheduleGroup>, defaultTime: string): ShownGroup[] {
	return shownScheduleGroups(filterScheduleItems(items, filter), today, isFiltered(filter), collapsed, defaultTime);
}

/** The tags the strip offers for the Schedule: those of `items` in the Schedule's order, and the lit ones. */
export function scheduleStripTags(items: readonly ScheduledItem[], lit: readonly string[], defaultTime: string): string[] {
	return stripTags(inScheduleOrder(items, defaultTime).map((item) => item.carried), lit);
}
