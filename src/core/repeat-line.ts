import { tickedAt, type DoneAt } from './archive';
import { END_MARK, endOf, FIELD_END, findRunStart, isDoneStatus, joinItemLine, MARK_PATTERN, markTime, parseItemLine, splitTail, tailFields, untickLine, type ItemLineParts } from './item-line';
import { addDays, nextDay, readEnd, readRule, stepDay, writeEnd, writeRule, type RepeatEnd, type RepeatRule } from './repeat';
import { moveWhen, reminderOf, setReminder } from './reminder';
import { dayOf, daysFrom, isRealDay, setWhen, whenOf } from './when';

export type RepeatProblem = 'rule' | 'end' | 'date';

/** A repeating line, read as it is written: what its rule and end say and the first thing that stops it repeating. */
export interface LineRepeat {
	/** The text after `🔁`. */
	ruleText: string;
	rule: RepeatRule | null;
	end: RepeatEnd | null;
	problem: RepeatProblem | null;
}

/** What the repeat popover starts from: the rule and end a line reads as. */
export interface RepeatDraft {
	rule: RepeatRule;
	end: RepeatEnd | null;
}

const MESSAGES: Record<RepeatProblem, string> = {
	rule: "This item repeats in a way PrinceLists can't follow, so it isn't ticked.",
	end: "This item's 🔚 end can't be read, so it isn't ticked.",
	date: "This item has a date that doesn't exist, so it isn't ticked.",
};

// What a save says instead of the tick's message. A draft can't give a line whose rule can't be read, so
// that problem keeps the tick's.
const SAVE_MESSAGES: Partial<Record<RepeatProblem, string>> = {
	end: "This item's 🔚 end can't be read, so the repeat isn't saved.",
	date: "This item has a date that doesn't exist, so the repeat isn't saved.",
};

export class RepeatingItemError extends Error {
	constructor(readonly problem: RepeatProblem, message: string = MESSAGES[problem]) {
		super(message);
		this.name = 'RepeatingItemError';
	}
}

export const REPEAT_MARK = '🔁';
const EVERY_DAY: RepeatRule = { every: 1, unit: 'day', onLast: false, whenDone: false };
const REPEAT_PREFIX = /^🔁\uFE0F?/;
const END_PREFIX = /^ +🔚\uFE0F? */;
const DAY_LENGTH = '2026-11-13'.length;
// Due, scheduled, then start: Tasks' order. Each kind reads as one, as `whenOf` reads ⏳ and ⌛.
const ANCHOR_KINDS = [['📅', '📆', '🗓'], ['⏳', '⌛'], ['🛫']];
const DATE_FIELD = new RegExp(`(📅|📆|🗓|⏳|⌛|🛫)\uFE0F? *(\\d{4}-\\d{2}-\\d{2})${FIELD_END}`, 'g');
const EVERY_MARK = new RegExp(MARK_PATTERN, 'g');

interface DateField {
	mark: string;
	day: string;
	/** Where the field's digits start in the text it was read from. */
	digitsAt: number;
}

/** How a done repeating line comes back. */
interface Comeback {
	rule: RepeatRule;
	end: RepeatEnd | null;
	anchor: string | null;
	/** The day it comes back on. */
	day: string;
}

/** What the line's `🔁` and `🔚` say, or null when the line doesn't repeat. */
export function repeatOf(line: string): LineRepeat | null {
	const parts = parseItemLine(line);
	return parts && repeatIn(parts, splitTail(parts.tail).fields);
}

/** The day a repeat counts from: the earliest due date, else the earliest scheduled, else the earliest start; null when none is a real day. */
export function anchorOf(line: string): string | null {
	const parts = parseItemLine(line);
	return parts && anchorIn(splitTail(parts.tail).fields);
}

/** Whether the line has a start, scheduled or due field with a date, real or not. */
export function hasDate(line: string): boolean {
	const parts = parseItemLine(line);
	return parts !== null && dateFieldsIn(splitTail(parts.tail).fields).length > 0;
}

/**
 * The day a done repeating line comes back on, or null when it never does: it isn't a line this
 * plugin ticked, its rule can't be followed, it was the last time, or its dates can't move there
 * without leaving 0000-01-01 to 9999-12-31.
 */
export function backDay(line: string, now: Date): string | null {
	return comebackOf(line, now)?.day ?? null;
}

/**
 * What the done repeating `line` becomes at `now`: open, with its dates on the latest date it has
 * come due by and its count down by one. Null when it isn't due by today or its dates can't move there.
 */
export function comeBack(line: string, now: Date): string | null {
	const comeback = comebackOf(line, now);
	const today = dayOf(now);
	if (comeback === null || comeback.day > today) return null;
	const { rule, end, anchor } = comeback;
	let due = comeback.day;
	if (anchor !== null && !rule.whenDone) {
		const withinEnd = (day: string) => !(end?.kind === 'date' && day > end.day);
		let next = stepDay(due, rule);
		while (next !== null && next <= today && withinEnd(next)) {
			due = next;
			next = stepDay(due, rule);
		}
	}
	return applyComeback(line, comeback, due);
}

/**
 * The line a ticked repeating item will become on its next repeat date, worked out from the line
 * text alone without `now`, so every device projects the same next repeat regardless of local clock
 * or time zone. Null when the line isn't a ticked repeating item that comes back or has no readable
 * tick day or anchor.
 */
export function nextRepeatLine(line: string): string | null {
	const comeback = comebackOf(line, null);
	return comeback === null ? null : applyComeback(line, comeback, comeback.day);
}

function applyComeback(line: string, { end, anchor }: Comeback, due: string): string | null {
	const open = parseItemLine(untickLine(line));
	if (!open) return null;
	const counted = { ...open, end: countDown(open.end, end) };
	if (anchor === null) return moveWhen(joinItemLine(counted), due);
	const { fields, end: afterFields } = splitTail(open.tail);
	const moved = moveDates(fields, daysFrom(anchor, due));
	return moved === null ? null : withReminderMoved(joinItemLine({ ...counted, tail: moved + afterFields }), line, anchor, due);
}

/** Whether `draft` can be written to a line and read back, which a rule of `every 0` or an end with no date can't. */
export function canWrite(draft: RepeatDraft): boolean {
	return readRule(writeRule(draft.rule)) !== null && (draft.end === null || readEnd(` ${writeEnd(draft.end)}`.replace(END_PREFIX, '')) !== null);
}

/**
 * What the repeat popover shows for `line`: its rule and end, or every day for a line that doesn't
 * repeat, with its end taken from a `🔚` the title ends in that reads as one. 'read-only' for a rule
 * or end the plugin can't read, which the popover only shows and can remove.
 */
export function draftOf(line: string): RepeatDraft | 'read-only' {
	const repeat = repeatOf(line);
	if (repeat) {
		if (repeat.problem === 'rule' || repeat.problem === 'end' || repeat.rule === null) return 'read-only';
		return { rule: repeat.rule, end: repeat.end };
	}
	const parts = parseItemLine(line);
	const endText = parts ? endOf(parts.title) : '';
	return { rule: EVERY_DAY, end: endText === '' ? null : readEnd(endText.replace(END_PREFIX, '')) };
}

/**
 * The draft a popover reopens with after its Save was refused: the user's own while the line still
 * reads as it did when the popover opened (a refusal they didn't cause shouldn't lose what they
 * set), else one read from the line as it reads now. That happens when the view's own edit changed
 * the line while the popover was open, as a comeback does for a ticked item whose date came due.
 * An outside change to the line closes the popover instead.
 */
export function draftAfterRefusal(draft: RepeatDraft | 'read-only', openedText: string, lineText: string): RepeatDraft | 'read-only' {
	return lineText === openedText ? draft : draftOf(lineText);
}

/**
 * The line repeating by `rule` and ending as `end` says, or never for null. A line with no date gets
 * a `⏳` on `today`; an existing `🔁` and `🔚` are replaced in place.
 */
export function setRepeat(line: string, rule: RepeatRule, end: RepeatEnd | null, today: string): string {
	if (!parseItemLine(line)) return line;
	const dated = hasDate(line) ? line : setWhen(line, today);
	const parts = parseItemLine(dated) as ItemLineParts;
	const { fields, end: afterFields } = splitTail(parts.tail);
	const field = `${REPEAT_MARK} ${writeRule(rule)}`;
	const span = repeatSpan(fields);
	const repeatedBefore = span !== undefined;
	const changed = span
		? fields.slice(0, span.from) + field + fields.slice(span.to)
		: `${fields} ${field}`;
	// Reading again lets a `🔚` that sat in the title count as the end now that the line repeats.
	const repeating = parseItemLine(joinItemLine({ ...parts, tail: changed + afterFields })) as ItemLineParts;
	// A title `🔚` that is no end was title text before the line repeated, and stays so.
	const kept = !repeatedBefore && repeating.end !== '' && readEnd(repeating.end.replace(END_PREFIX, '')) === null ? repeating.end : '';
	const newEnd = kept + (end === null ? '' : ` ${writeEnd(end)}`);
	// An end after an empty title leaves the tail's first field touching it.
	const needsSpace = repeating.title + newEnd + repeating.marks !== '' && !/^\s/.test(repeating.tail);
	return joinItemLine({ ...repeating, end: newEnd, tail: needsSpace ? ` ${repeating.tail}` : repeating.tail });
}

/**
 * `line` if it repeats in a way a tick can follow. Throws RepeatingItemError, with a message that says
 * the repeat isn't saved, when it doesn't, so a save never writes a line the plugin then refuses to tick.
 */
export function ensureTickable(line: string): string {
	const problem = repeatOf(line)?.problem;
	if (problem) throw new RepeatingItemError(problem, SAVE_MESSAGES[problem]);
	return line;
}

/** The line without its `🔁` and `🔚`, each with the spaces before it. */
export function removeRepeat(line: string): string {
	const parts = parseItemLine(line);
	if (!parts) return line;
	const { fields, end: afterFields } = splitTail(parts.tail);
	const span = repeatSpan(fields);
	if (!span) return line;
	const runStart = findRunStart(fields, span.from, (char) => /\s/.test(char));
	const spaceEnd = span.to + fields.slice(span.to).search(/\S|$/);
	const isGlued = spaceEnd === span.to && span.to < fields.length;
	const startsLine = runStart === 0 && parts.title + parts.marks === '';
	const kept = isGlued
		? fields.slice(0, span.from) + fields.slice(span.to)
		: fields.slice(0, runStart) + fields.slice(startsLine ? spaceEnd : span.to);
	return joinItemLine({ ...parts, end: '', tail: kept + afterFields });
}

/**
 * The line without its `⏳` and `⌛` dates (its When), and without its `⏰` when it had a When (a
 * `📅` or `🛫` doesn't count), and without its repeat when that leaves it no date to repeat from.
 */
export function removeWhen(line: string): { line: string; repeatRemoved: boolean } {
	const dateless = setWhen(line, null);
	const withoutWhen = dateless === line ? line : setReminder(dateless, null);
	if (repeatOf(withoutWhen) === null || hasDate(withoutWhen)) return { line: withoutWhen, repeatRemoved: false };
	return { line: removeRepeat(withoutWhen), repeatRemoved: true };
}

// The `⏰` goes to the When the line came back with; with no When it moves by the anchor's change, as the dates do.
function withReminderMoved(back: string, done: string, anchor: string, due: string): string {
	const reminder = reminderOf(done);
	if (reminder === null) return back;
	const when = whenOf(back);
	const day = when ?? addDays(reminder.day, daysFrom(anchor, due));
	return day === null ? back : setReminder(back, { ...reminder, day });
}

function repeatIn(parts: ItemLineParts, fields: string): LineRepeat | null {
	const span = repeatSpan(fields);
	if (!span) return null;
	const ruleText = fields.slice(span.from, span.to).replace(REPEAT_PREFIX, '').trim();
	const rule = readRule(ruleText);
	const end = parts.end === '' ? null : readEnd(parts.end.replace(END_PREFIX, ''));
	return { ruleText, rule, end, problem: problemOf(parts.title, parts.end, rule, end, fields) };
}

function anchorIn(fields: string): string | null {
	const real = dateFieldsIn(fields).filter((field) => isRealDay(field.day));
	for (const marks of ANCHOR_KINDS) {
		const days = real.filter((field) => marks.includes(field.mark)).map((field) => field.day).sort();
		if (days[0] !== undefined) return days[0];
	}
	return null;
}

// Reads the line's fields once for `backDay`, `comeBack`, and `nextRepeatLine`.
// Passing `now = null` reads the earliest valid ✔ mark without comparing against a clock.
function comebackOf(line: string, now: Date | null): Comeback | null {
	// Most lines don't repeat, and a list checks every line on each redraw: skip them before parsing.
	if (!line.includes(REPEAT_MARK)) return null;
	const parts = parseItemLine(line);
	if (!parts) return null;
	const done = now === null ? earliestTickWithoutClock(parts) : tickedAt(parts, now);
	if (!done) return null;
	// A done 🔁 line with no ✔ is a Tasks history line.
	if (!parts.marks.includes('✔')) return null;
	const { fields } = splitTail(parts.tail);
	const repeat = repeatIn(parts, fields);
	if (!repeat || repeat.problem !== null || repeat.rule === null) return null;
	const { rule, end } = repeat;
	const anchor = anchorIn(fields);
	const tickDay = done.kind === 'at' ? dayOf(done.time) : anchor;
	let next: string | null;
	if (tickDay === null) next = now === null ? null : dayOf(now);
	else if (anchor === null || rule.whenDone) next = stepDay(tickDay, rule);
	else next = nextDay(anchor, rule, tickDay);
	if (next === null || isLastTime(end, next)) return null;
	if (anchor !== null && moveDates(fields, daysFrom(anchor, next)) === null) return null;
	return { rule, end, anchor, day: next };
}

function earliestTickWithoutClock(parts: ItemLineParts): DoneAt | null {
	if (!isDoneStatus(parts.status)) return null;
	let earliest: Date | null = null;
	for (const [mark] of parts.marks.matchAll(EVERY_MARK)) {
		const time = markTime(mark);
		if (!time) continue;
		if (!earliest || time < earliest) earliest = time;
	}
	return earliest ? { kind: 'at', time: earliest } : { kind: 'longAgo' };
}

function repeatSpan(fields: string): { from: number; to: number } | undefined {
	return tailFields(fields).find(({ from }) => fields.startsWith(REPEAT_MARK, from));
}

function dateFieldsIn(fields: string): DateField[] {
	return [...fields.matchAll(DATE_FIELD)].map((found) => ({
		mark: found[1] as string,
		day: found[2] as string,
		digitsAt: found.index + found[0].length - DAY_LENGTH,
	}));
}

function problemOf(title: string, endText: string, rule: RepeatRule | null, end: RepeatEnd | null, fields: string): RepeatProblem | null {
	if (rule === null) return 'rule';
	if ((endText !== '' && end === null) || title.includes(END_MARK)) return 'end';
	if (dateFieldsIn(fields).some((field) => !isRealDay(field.day))) return 'date';
	return null;
}

function isLastTime(end: RepeatEnd | null, next: string): boolean {
	if (end === null) return false;
	return end.kind === 'times' ? end.left === 1 : next > end.day;
}

// Only the digits change, so the count's spelling and spacing stay as written.
function countDown(endText: string, end: RepeatEnd | null): string {
	if (end?.kind !== 'times') return endText;
	return endText.replace(/\d+(?=x\s*$)/i, String(end.left - 1));
}

/** The fields with each date field's day moved by `days`, or null when one leaves 0000-01-01 to 9999-12-31. */
function moveDates(fields: string, days: number): string | null {
	let moved = '';
	let copied = 0;
	for (const { day, digitsAt } of dateFieldsIn(fields)) {
		const shifted = addDays(day, days);
		if (shifted === null) return null;
		moved += fields.slice(copied, digitsAt) + shifted;
		copied = digitsAt + DAY_LENGTH;
	}
	return moved + fields.slice(copied);
}
