import { isArchived } from './archive';
import { dayColor, type DayColors } from './day-color';
import { splitAtx } from './edit-headings';
import { getItemNotes } from './edit-items';
import type { WordSearch } from './find-spans';
import { isDoneStatus, parseItemLine, type ItemLineParts } from './item-line';
import { carriedTags, inheritedTags, withoutListTags, type InheritedTags } from './inherited-tags';
import { inlineTags, itemTags } from './item-tags';
import type { Line } from './lines';
import { isOverdue } from './overdue';
import type { ItemBlock, ListModel, TextBlock } from './parse';
import { backDay, repeatOf } from './repeat-line';
import { reminderOf, reminderText, type Reminder } from './reminder';
import { splitStar } from './star';
import { sortSectionRows, type ListSort } from './sort';
import { isAnyLit, meetsLitTags, stripTags, type LitTags } from './tags';
import { whenOf } from './when';

export interface ItemRow {
	kind: 'item';
	titleLine: number;
	title: string;
	/** The checkbox's accessible name: the title, or the rest of the line when the title is empty. */
	label: string;
	done: boolean;
	/** Done the archive delay or longer ago, so hidden unless "Show archived items" is on. */
	archived: boolean;
	starred: boolean;
	/** The item's When, `YYYY-MM-DD`, or null. */
	when: string | null;
	/** The item's tags without their `#`: the title's, then the tail's. */
	tags: string[];
	/** The tail's tags, which the card shows apart from the title. */
	tailTags: string[];
	/**
	 * The item has a `🔁` field: open, whether or not PrinceLists can follow it, or done and coming
	 * back. `timelessItemRow` counts only an open one, since whether a done one comes back depends on
	 * the day.
	 */
	repeats: boolean;
	/** The item's `⏰` field, or null. */
	reminder: Reminder | null;
}

/** A block the plugin leaves alone, such as a paragraph, table or code block, as its raw lines. */
export interface UntouchedRow {
	kind: 'untouched';
	start: number;
	text: string;
}

/** A paragraph between items, which the view draws and edits as a text. */
export interface TextRow {
	kind: 'text';
	start: number;
	/** The paragraph's lines as written. */
	text: string;
	/** The tags written in it, without their `#`. */
	tags: string[];
}

export type ListRow = ItemRow | UntouchedRow | TextRow;

export interface SectionRows {
	/** null for the unnamed section before the first heading. */
	heading: { line: number; text: string } | null;
	/** In file order, with each contiguous item run sorted when `filter.sort` is set. */
	rows: ListRow[];
	/** The heading is collapsed, whether or not a filter shows rows under it. */
	collapsed: boolean;
}

/** What Cmd+F's field holds: the text as typed, and the view's word search for it, which core only calls. */
export interface Find {
	text: string;
	matches: (text: string) => boolean;
	/** Each word's own search, one per space-separated word of `text`, to color what it matches. */
	words: readonly WordSearch[];
}

export interface RowFilter {
	showArchived: boolean;
	/** "Show starred only": hides every item that isn't starred. */
	starredOnly: boolean;
	/** How long after its tick a done item is archived. */
	archiveDelayMs: number;
	/** What Cmd+F's field finds, or null while it holds nothing. */
	find: Find | null;
	/** What the tag strip has lit. */
	lit: LitTags;
	/**
	 * The open card's item or the open text's first line, which shows whether or not it matches or its
	 * section is collapsed.
	 */
	keepLine: number | null;
	/** The heading lines whose sections show only the heading while nothing filters the list. */
	collapsed: ReadonlySet<number>;
	/** View-only sort applied to each contiguous item run; defaults to `'none'`. */
	sort?: ListSort;
	/** Fallback `HH:MM` for date-only reminders when sorting by date. */
	defaultReminderTime?: string;
}

const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;

// Every heading stays, even when all of its items are hidden. Content the plugin leaves alone stays
// too, except while a query, "Show starred only", a lit tag or No tag filters the list: then only the items
// and texts that match show under the headings. A collapsed section shows only its heading, unless
// the list is filtered.
// Archived is worked out from `now` on each redraw, never written down (spec, "Done and archived").
export function visibleSections(lines: readonly Line[], model: ListModel, now: Date, filter: RowFilter, inherited: InheritedTags): SectionRows[] {
	const filtering = isFiltered(filter);
	return model.sections.map(({ headingLine, items }, i) => {
		const start = headingLine ?? model.contentStart;
		const end = model.sections[i + 1]?.headingLine ?? lines.length;
		const collapsed = headingLine !== null && filter.collapsed.has(headingLine);
		const shown: ListRow[] = items.flatMap((item) => {
			const row = itemRow((lines[item.titleLine] as Line).text, item.titleLine, now, filter.archiveDelayMs);
			if (!isShown(row, filter.showArchived)) return [];
			if (item.titleLine === filter.keepLine) return [row];
			if (filtering) return (!filter.starredOnly || row.starred) && meetsLitTags(carriedTags(row.tags, inherited.bySection[i] ?? inherited.list), filter.lit) && itemMatches(lines, item, row, filter.find) ? [row] : [];
			return collapsed ? [] : [row];
		});
		const carried = inherited.bySection[i] ?? inherited.list;
		for (const block of model.texts) {
			if (block.start < start || block.start >= end) continue;
			const row = textRow(lines, block);
			if (block.start === filter.keepLine) shown.push(row);
			else if (filtering ? textMatches(row, carried, filter) : !collapsed) shown.push(row);
		}
		const heading = headingLine === null ? null : { line: headingLine, text: headingText(lines, headingLine) };
		const sort = filter.sort ?? 'none';
		const defaultReminderTime = filter.defaultReminderTime ?? '09:00';
		if (filtering || collapsed) {
			const ordered = shown.sort((a, b) => firstLine(a) - firstLine(b));
			return { heading, rows: sortSectionRows(ordered, sort, defaultReminderTime), collapsed };
		}
		for (const block of model.untouched) {
			if (block.start < start || block.start >= end) continue;
			const text = lines.slice(block.start, block.end).map((line) => line.text).join('\n');
			shown.push({ kind: 'untouched', start: block.start, text });
		}
		const ordered = shown.sort((a, b) => firstLine(a) - firstLine(b));
		return { heading, rows: sortSectionRows(ordered, sort, defaultReminderTime), collapsed };
	});
}

/** Whether a filter is on in a list with items and `sections`, visibleSections' for `filter`, show no row. */
export function findsNothing(model: ListModel, filter: RowFilter, sections: readonly SectionRows[]): boolean {
	const hasItems = model.sections.some(({ items }) => items.length > 0);
	return isFiltered(filter) && hasItems && sections.every(({ rows }) => rows.length === 0);
}

/** Whether a query, "Show starred only", a lit tag or No tag filters what shows. */
export function isFiltered(filter: { find: Find | null; starredOnly: boolean; lit: LitTags }): boolean {
	return filter.find !== null || filter.starredOnly || isAnyLit(filter.lit);
}

/**
 * What each section of the list inherits: the list's tags, and the tags of its heading, which a
 * lower heading doesn't inherit.
 */
export function listInheritedTags(lines: readonly Line[], model: ListModel, listTags: readonly string[]): InheritedTags {
	return inheritedTags(listTags, model.sections.map(({ headingLine }) => (headingLine === null ? null : headingText(lines, headingLine))));
}

/**
 * The tags the strip offers for a list: those of every item shown (archived ones only while
 * `shown.showArchived`) and every text, in file order, and the lit ones, whether or not anything
 * carries them. An item or text counts its heading's tags too, but not the list's own, which every
 * item and text carries.
 */
export function listStripTags(
	lines: readonly Line[],
	model: ListModel,
	now: Date,
	shown: { showArchived: boolean; archiveDelayMs: number },
	lit: readonly string[],
	inherited: InheritedTags,
): string[] {
	const sectionTags = (section: number) => inherited.bySection[section] ?? inherited.list;
	const carried = model.sections.flatMap(({ items }, i) => items.map((item) => ({ item, section: i }))).flatMap(({ item, section }) => {
		const row = itemRow((lines[item.titleLine] as Line).text, item.titleLine, now, shown.archiveDelayMs);
		return isShown(row, shown.showArchived) ? [withoutListTags(carriedTags(row.tags, sectionTags(section)), inherited.list)] : [];
	});
	const fromTexts = model.texts.map((block) => withoutListTags(carriedTags(textRow(lines, block).tags, sectionTags(sectionIndexOf(model, block.start))), inherited.list));
	return stripTags([...carried, ...fromTexts], lit);
}

/** Whether visibleSections draws the item on `titleLine` as a row. */
export function isItemVisible(lines: readonly Line[], model: ListModel, now: Date, filter: RowFilter, titleLine: number, inherited: InheritedTags): boolean {
	return visibleSections(lines, model, now, filter, inherited).some(({ rows }) => rows.some((row) => row.kind === 'item' && row.titleLine === titleLine));
}

function textRow(lines: readonly Line[], block: TextBlock): TextRow {
	const text = lines.slice(block.start, block.end).map((line) => line.text).join('\n');
	return { kind: 'text', start: block.start, text, tags: inlineTags(text) };
}

// Under a filter a text shows as an item would, but it has no star and no notes.
function textMatches(row: TextRow, inherited: readonly string[], filter: RowFilter): boolean {
	return !filter.starredOnly && meetsLitTags(carriedTags(row.tags, inherited), filter.lit) && (filter.find === null || filter.find.matches(row.text));
}

function sectionIndexOf(model: ListModel, line: number): number {
	const after = model.sections.findIndex(({ headingLine }) => headingLine !== null && headingLine > line);
	return (after === -1 ? model.sections.length : after) - 1;
}

function itemMatches(lines: readonly Line[], item: ItemBlock, row: ItemRow, find: Find | null): boolean {
	if (find === null) return true;
	return find.matches([row.title, getItemNotes(lines, item)].join('\n')) || whenMatches(row.when, find) || whenMatches(row.reminder && reminderText(row.reminder), find);
}

/** Whether the typed text is part of `when`, a day or a reminder as the file writes it, letter for letter. */
export function whenMatches(when: string | null, find: Find): boolean {
	return when !== null && when.includes(find.text);
}

// A done item is hidden once it is archived, unless "Show archived items" is on.
function isShown(row: ItemRow, showArchived: boolean): boolean {
	return showArchived || !row.archived;
}

// Leaves out the headings and rows whose first line is in `range`: while the list note's field has
// focus, its carried range is still the note being typed, even where the file now parses a heading or
// an item there, until the field loses focus and the list is drawn again.
export function withoutRange(sections: SectionRows[], range: { start: number; end: number } | null): SectionRows[] {
	if (!range) return sections;
	const inRange = (line: number) => line >= range.start && line < range.end;
	return sections.map(({ heading, rows, collapsed }) => ({
		heading: heading && !inRange(heading.line) ? heading : null,
		rows: rows.filter((row) => !inRange(firstLine(row))),
		collapsed,
	}));
}

export function itemRow(text: string, titleLine: number, now: Date, archiveDelayMs: number): ItemRow {
	const row = timelessItemRow(text, titleLine);
	// A done item keeps its repeat icon only while it will come back.
	const repeats = row.done ? backDay(text, now) !== null : row.repeats;
	return { ...row, archived: row.done && isArchived(text, now, archiveDelayMs), repeats };
}

/**
 * Whether a tick or an untick from `was` to `ticked` must redraw the list rather than change the
 * row in place: it reorders the item under `'unticked'` sort, hides the item, changes its repeat
 * icon, or changes whether it's overdue or the color `colors` give its day.
 */
export function tickRedraws(
	was: ItemRow,
	ticked: ItemRow,
	today: string,
	showArchived: boolean,
	colors: DayColors,
	sort: ListSort = 'none',
): boolean {
	if (sort === 'unticked' && ticked.done !== was.done) return true;
	if (ticked.archived && !showArchived) return true;
	if (ticked.repeats !== was.repeats) return true;
	if (ticked.when === null) return false;
	return isOverdue(ticked.when, today, ticked.done) !== isOverdue(ticked.when, today, was.done)
		|| dayColor(ticked.when, today, ticked.done, colors) !== dayColor(ticked.when, today, was.done, colors);
}

/** The fields of an item's row that don't depend on the time: all but `archived`. */
export function timelessItemRow(text: string, titleLine: number): Omit<ItemRow, 'archived'> {
	// parseList makes an item only of a line parseItemLine reads.
	const parts = parseItemLine(text) as ItemLineParts;
	const { plain, star } = splitStar(parts.title);
	const label = plain === '' ? (parts.end + parts.marks + parts.tail).trim() : plain;
	const { tags, tailTags } = itemTags(text);
	const done = isDoneStatus(parts.status);
	return { kind: 'item', titleLine, title: plain, label, done, starred: star !== '', when: whenOf(text), tags, tailTags, repeats: !done && repeatOf(text) !== null, reminder: reminderOf(text) };
}

function firstLine(row: ListRow): number {
	return row.kind === 'item' ? row.titleLine : row.start;
}

// The heading's raw text: an ATX heading without its # runs, or a setext heading's lines up to its
// underline, joined with spaces as a soft line break renders. `headingLine` is a section's, so for a
// setext heading it is the first text line, past any link reference definitions. The first
// underline-shaped line below it is its underline: an earlier one would have ended the heading.
export function headingText(lines: readonly Line[], headingLine: number): string {
	const atx = splitAtx((lines[headingLine] as Line).text);
	if (atx) return atx.content;
	const texts: string[] = [];
	for (let i = headingLine; i < lines.length && !SETEXT_UNDERLINE.test((lines[i] as Line).text); i++) {
		texts.push((lines[i] as Line).text.trim());
	}
	return texts.join(' ');
}
