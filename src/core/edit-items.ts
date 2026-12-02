import { blockKey, replaceRun, UnsafeEditError } from './edit-check';
import { gapEnd, hasLineBreak, isBlankAt } from './edit-lines';
import { isDoneStatus, parseItemLine, tickLine, toggleLine, untickLine } from './item-line';
import { dominantEol, spliceLines, type Line } from './lines';
import { columnOf, isBlank, stripIndent, type ItemBlock, type ListModel, type Section, type TextBlock } from './parse';
import { dropEndLines, range, reorderChecked, type Reordered } from './reorder';
import { backDay, RepeatingItemError, repeatOf } from './repeat-line';
import { setTitleKeepingStar } from './star';

// Callers of the item edits import it from here.
export { RepeatingItemError, UnsafeEditError };

/**
 * Where a moved item goes: after an item, first in a section, or on one side of a text, past the
 * empty lines below it or before the empty lines above it.
 */
export type MoveTarget = { after: ItemBlock } | { firstIn: Section } | { afterText: TextBlock } | { beforeText: TextBlock };

/** What ticking or unticking an item gives. */
export interface ToggledItem {
	lines: Line[];
	/** The date a repeating item ticked now comes back on, else null. */
	back: string | null;
	/** The same toggle as a function of the title line, for a title field that saved it (see syncTitleField). */
	retitle: (line: string) => string;
}

/**
 * Ticks an open item, or unticks a done one. A repeating item ticks like any other; throws
 * RepeatingItemError when it can't repeat, so its repeat is never lost.
 */
export function toggleItem(lines: readonly Line[], item: ItemBlock, now: Date): ToggledItem {
	const { text } = lines[item.titleLine] as Line;
	const parts = parseItemLine(text);
	const toggled = (line: string, back: string | null): ToggledItem => ({
		lines: replaceLine(lines, item.titleLine, line),
		back,
		retitle: (saved) => toggleLine(saved, now),
	});
	if (parts && isDoneStatus(parts.status)) return toggled(untickLine(text), null);
	const problem = repeatOf(text)?.problem;
	if (problem) throw new RepeatingItemError(problem);
	const ticked = tickLine(text, now);
	return toggled(ticked, backDay(ticked, now));
}

/** The lines with the item's title set to `title`, keeping the item's star; throws on a line break. */
export function setItemTitle(lines: readonly Line[], item: ItemBlock, title: string): Line[] {
	return replaceLine(lines, item.titleLine, setTitleKeepingStar((lines[item.titleLine] as Line).text, oneLine(title)));
}

export function insertItem(
	lines: readonly Line[],
	model: ListModel,
	after: ItemBlock | null,
	title: string,
): { lines: Line[]; titleLine: number } {
	const at = after ? after.endLine : firstLineIn(lines, model, model.sections[0] as Section);
	return insertAt(lines, model, at, title);
}

export function insertItemInSection(
	lines: readonly Line[],
	model: ListModel,
	section: Section,
	title: string,
): { lines: Line[]; titleLine: number } {
	return insertAt(lines, model, firstLineIn(lines, model, section), title);
}

/** Inserts an item on one side of a text, where a moved item lands. */
export function insertItemBesideText(
	lines: readonly Line[],
	model: ListModel,
	side: { afterText: TextBlock } | { beforeText: TextBlock },
	title: string,
): { lines: Line[]; titleLine: number } {
	return insertAt(lines, model, targetLine(lines, model, side), title);
}

export function deleteItem(lines: readonly Line[], model: ListModel, item: ItemBlock): Line[] {
	const gapBefore = isBlankAt(lines, item.titleLine - 1);
	const end = gapBefore ? gapEnd(lines, item.endLine) : item.endLine;
	return replaceRun(lines, model, item.titleLine, end, [], { removed: [itemKey(lines, item)] });
}

export function moveItem(lines: readonly Line[], model: ListModel, item: ItemBlock, to: MoveTarget): Line[] {
	return moveItemWithLineMap(lines, model, item, to).lines;
}

// moveItem, and `moved[i]`, the line that line `i` went to, or null for an empty line it dropped from
// the end (spliceLines).
export function moveItemWithLineMap(
	lines: readonly Line[],
	model: ListModel,
	item: ItemBlock,
	to: MoveTarget,
): Reordered {
	if ('after' in to && to.after.titleLine === item.titleLine) return { lines: lines.slice(), moved: range(0, lines.length) };
	const from = sectionOf(model, item);
	const at = targetLine(lines, model, to);
	if (sectionAtLine(model, at) !== from) {
		return reorderChecked(lines, model, moveAcross(lines, item, at, gapThatMoves(lines, from, item), from.endLine));
	}
	// The texts in a section split it into groups. Within one, items trade slots; to another, the item
	// moves as to another section, except that its gap never goes to the end of its own section.
	if (groupOf(model, from, item.titleLine) === groupOf(model, from, at)) {
		const index = from.items.filter((other) => other !== item && other.titleLine < at).length;
		return reorderChecked(lines, model, reorderInSection(lines.length, from, item, index));
	}
	return dropNewBlankEnd(lines, reorderChecked(lines, model, moveToGroup(lines, item, at)));
}

// The item to `at`. Between two gaps, it takes the one below it along, so its old place keeps one,
// and puts it on the side of `at` without an empty line, so its new place doesn't double one.
function moveToGroup(lines: readonly Line[], item: ItemBlock, at: number): number[] {
	const gapStop = isBlankAt(lines, item.titleLine - 1) ? gapEnd(lines, item.endLine) : item.endLine;
	const block = range(item.titleLine, item.endLine);
	const gap = range(item.endLine, gapStop);
	const moving = isBlankAt(lines, at - 1) ? [...block, ...gap] : [...gap, ...block];
	const order: number[] = [];
	for (let i = 0; i <= lines.length; i++) {
		if (i === at) order.push(...moving);
		if (i < lines.length && (i < item.titleLine || i >= gapStop)) order.push(i);
	}
	return order;
}

// The first line of the item's notes, past the blank lines after its title, or its endLine.
export function notesStartLine(lines: readonly Line[], item: ItemBlock): number {
	let start = item.titleLine + 1;
	while (start < item.endLine && isBlank((lines[start] as Line).text)) start++;
	return start;
}

export function getItemNotes(lines: readonly Line[], item: ItemBlock): string {
	const start = notesStartLine(lines, item);
	const width = columnOf(item.notesIndent);
	return lines
		.slice(start, item.endLine)
		.map((line) => stripIndent(line.text, width))
		.join('\n');
}

function replaceLine(lines: readonly Line[], at: number, text: string): Line[] {
	return spliceLines(lines, at, 1, [{ text, eol: (lines[at] as Line).eol }]);
}

function insertAt(lines: readonly Line[], model: ListModel, at: number, title: string): { lines: Line[]; titleLine: number } {
	const line = { text: `- [ ] ${oneLine(title)}`, eol: dominantEol(lines) };
	return { lines: replaceRun(lines, model, at, at, [line], { added: [blockKey('item', [line.text])] }), titleLine: at };
}

function oneLine(title: string): string {
	if (hasLineBreak(title)) throw new Error('A title must be a single line');
	return title;
}

function itemKey(lines: readonly Line[], item: ItemBlock): string {
	return blockKey('item', lines.slice(item.titleLine, item.endLine).map((line) => line.text));
}

// A named section without items takes the item after its content: right under the heading, a
// paragraph there would become the item's lazy line. The top section's content is the list note, so
// the item goes past the note's blank lines, at the first heading or the end of the file.
function firstLineIn(lines: readonly Line[], model: ListModel, section: Section): number {
	const first = section.items[0];
	if (first) return first.titleLine;
	if (section.headingLine !== null) return section.endLine;
	return model.sections[1]?.headingLine ?? lines.length;
}

function sectionOf(model: ListModel, item: ItemBlock): Section {
	const section = model.sections.find((s) => s.items.some((i) => i.titleLine === item.titleLine));
	if (!section) throw new Error('The item is not in this model; parse the current lines again');
	return section;
}

// The line the moved item's lines go before.
function targetLine(lines: readonly Line[], model: ListModel, to: MoveTarget): number {
	if ('after' in to) return to.after.endLine;
	if ('firstIn' in to) return firstLineIn(lines, model, to.firstIn);
	if ('afterText' in to) return gapEnd(lines, to.afterText.end);
	let start = to.beforeText.start;
	while (isBlankAt(lines, start - 1)) start--;
	return start;
}

// The section a line goes in when lines are put before it: a heading's line ends the section above.
function sectionAtLine(model: ListModel, line: number): Section {
	const next = model.sections.findIndex((section) => section.headingLine !== null && section.headingLine >= line);
	return model.sections[(next === -1 ? model.sections.length : next) - 1] as Section;
}

// Which group of the section `line` is in: how many of its texts start before it.
function groupOf(model: ListModel, section: Section, line: number): number {
	const start = section.headingLine ?? model.contentStart;
	return model.texts.filter((text) => text.start > start && text.start < line).length;
}

// Within a section the items trade slots, the item taking place `index` among the others, and every
// gap, text and untouched block stays in its own.
function reorderInSection(count: number, section: Section, item: ItemBlock, index: number): number[] {
	const items = section.items.filter((i) => i.titleLine !== item.titleLine);
	items.splice(index, 0, item);
	const start = (section.items[0] as ItemBlock).titleLine;
	const order = range(0, start);
	let cursor = start;
	section.items.forEach((slot, k) => {
		const next = items[k] as ItemBlock;
		order.push(...range(cursor, slot.titleLine), ...range(next.titleLine, next.endLine));
		cursor = slot.endLine;
	});
	order.push(...range(cursor, count));
	return order;
}

// The item's lines before line `at`, and `gap`, if any, at `sectionEnd`, the end of the item's section.
function moveAcross(
	lines: readonly Line[],
	item: ItemBlock,
	at: number,
	gap: { start: number; end: number } | null,
	sectionEnd: number,
): number[] {
	const inGap = (i: number) => gap !== null && i >= gap.start && i < gap.end;
	const order: number[] = [];
	for (let i = 0; i <= lines.length; i++) {
		if (gap && i === sectionEnd) order.push(...range(gap.start, gap.end));
		// Gaps belong to slots, not to items, so the item joins its new place without one.
		if (i === at) order.push(...range(item.titleLine, item.endLine));
		if (i < lines.length && (i < item.titleLine || i >= item.endLine) && !inGap(i)) order.push(i);
	}
	return order;
}

// The gap above an item that ended the file stays when the item leaves, and would end the file. A move
// within a section drops such empty lines, leaving no more at the end than there were.
function dropNewBlankEnd(before: readonly Line[], result: Reordered): Reordered {
	return dropEndLines(result, blankEnd(result.lines) - blankEnd(before));
}

function blankEnd(lines: readonly Line[]): number {
	let count = 0;
	while (isBlankAt(lines, lines.length - 1 - count)) count++;
	return count;
}

// When an item leaves its section, the gap after it moves to the section's end if it would
// otherwise double the gap before the item, as deleteItem's does, or if it sat between the item and
// the next one with no item directly before. The gap before the item never moves: whatever follows
// the item would then follow the previous item directly, and a paragraph there would become its
// lazy line.
function gapThatMoves(lines: readonly Line[], section: Section, item: ItemBlock): { start: number; end: number } | null {
	const k = section.items.findIndex((i) => i.titleLine === item.titleLine);
	const after = { start: item.endLine, end: gapEnd(lines, item.endLine) };
	if (after.end === after.start) return null;
	if (isBlankAt(lines, item.titleLine - 1)) return after;
	const previousIsAdjacent = section.items[k - 1]?.endLine === item.titleLine;
	return section.items[k + 1]?.titleLine === after.end && !previousIsAdjacent ? after : null;
}
