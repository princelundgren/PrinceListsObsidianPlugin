export interface ItemLineParts {
	/** Up to and including the `[`, e.g. `- [` or `12. [`. */
	before: string;
	/** One character. */
	status: string;
	/** `] `. */
	afterStatus: string;
	title: string;
	/** On a line whose tail has a `🔁`, the `🔚` field at the end of the title with the spaces before it, or ''. */
	end: string;
	/** The run of ✔ fields right before the tail, with its leading space, or ''. */
	marks: string;
	/** Trailing Tasks fields, #tags, block ID and trailing whitespace, verbatim, or ''. */
	tail: string;
}

export const TASKS_SIGNIFIERS = [
	...['🔺', '⏫', '🔼', '🔽', '⏬'],
	...['🛫', '➕', '⏳', '⌛', '📅', '📆', '🗓', '✅', '❌'],
	...['🔁', '🏁', '🆔', '⛔'],
] as const;

// The end of a field, for a pattern to end with: whitespace, the end of the fields, or the next
// field's emoji, which Tasks needs no space before. Its capture group holds what ended the field,
// which `setWhen` reads.
export const FIELD_END = `(?=(\\s|$|${TASKS_SIGNIFIERS.join('|')}))`;

// Ported from obsidian-tasks (MIT license), src/TaskSerializer/DefaultTaskSerializer.ts at tag
// 8.6.0 (d37646b, identical to main at fa04fc1): the value format of each signifier, and the
// optional U+FE0F that Tasks accepts after every one of them. Like Tasks, each pattern is
// anchored to the end of the line so fields can be peeled off from the right, and none has the
// `u` flag: Tasks removed it in fieldRegex "to fix parsing on iPadOS/iOS 18.6 and 26 Public
// Beta 2".
const VS16 = '\\uFE0F?';
const ID = '[a-zA-Z0-9\\-_]+';
const TRAILING_FIELDS = [
	`(?:🔺|⏫|🔼|🔽|⏬)${VS16}$`,
	`(?:🛫|➕|⏳|⌛|📅|📆|🗓|✅|❌)${VS16} *\\d{4}-\\d{2}-\\d{2}$`,
	// PrinceLists' own, which Tasks doesn't read: it peels `⏰` so a Tasks field before it still reads.
	// `FIELD_END` doesn't end a field at a glued `⏰`, so in `⏳ 2026-12-04⏰ 2026-12-04 09:00` the
	// reminder reads and the When doesn't.
	`⏰${VS16} *\\d{4}-\\d{2}-\\d{2}(?: \\d{2}:\\d{2})?$`,
	// Tasks' pattern has ` *` before a class that takes spaces too, so the two would split a run every way.
	`🔁${VS16}[a-zA-Z0-9, !]+$`,
	`🏁${VS16} *[a-zA-Z]+$`,
	// Tasks' taskIdSequenceRegex also allows spaces after each id, which backtracks exponentially
	// on a long line. The body is trimmed first, so this accepts the same lines.
	`⛔${VS16} *${ID}(?: *, *${ID})*$`,
	`🆔${VS16} *${ID}$`,
	// Tasks' hashTagsFromEnd: a tag may follow any field, so tags and fields can interleave.
	'(?:^|\\s)#[^ !@#$%^&*(),.?":{}|<>]+$',
].map((source) => new RegExp(source));

// The `s` flag lets the rest take U+2028 and U+2029, which `.` stops at but CommonMark doesn't.
const ITEM_PATTERN = /^(\s*(?:[-*+]|\d+[.)])[ \t]+\[)([^\]])(\] )(.*)$/s;
const BLOCK_ID = '\\^[A-Za-z0-9-]+';
export const BLOCK_ID_PATTERN = new RegExp(` ${BLOCK_ID}$`);
/** A text that is only a block ID. */
export const BARE_BLOCK_ID = new RegExp(`^${BLOCK_ID}$`);
const MARK_SOURCE = `✔${VS16} +\\d{4}-\\d{2}-\\d{2}(?: \\d{2}:\\d{2})?`;
export const MARK_PATTERN = new RegExp(MARK_SOURCE);
const MARK_AT = new RegExp(MARK_SOURCE, 'y');
const ONE_MARK_PATTERN = new RegExp(MARK_SOURCE, 'g');
const MARK_TIME_PATTERN = new RegExp(
	`^(?:✔${VS16} +(\\d{4})-(\\d{2})-(\\d{2})(?: (\\d{2}):(\\d{2}))?|✅${VS16} *(\\d{4})-(\\d{2})-(\\d{2}))$`,
);
export const DONE_DATE_PATTERN = new RegExp(`✅${VS16} *\\d{4}-\\d{2}-\\d{2}`);
const DONE_DATE_FIELD = new RegExp(DONE_DATE_PATTERN, 'g');
const REPEAT_FIELD = new RegExp(`🔁${VS16} *[a-zA-Z0-9, !]+`);
export const END_MARK = '🔚';

export function parseItemLine(text: string): ItemLineParts | null {
	const match = ITEM_PATTERN.exec(text);
	if (!match) return null;
	const [, before = '', status = '', afterStatus = '', rest = ''] = match;

	// Tasks trims the whole line before it strips the block link, so trailing whitespace must not
	// hide a field, a block ID or a mark.
	const trimmed = rest.trimEnd();
	const trailing = rest.slice(trimmed.length);
	const blockId = BLOCK_ID_PATTERN.exec(trimmed)?.[0] ?? '';
	const body = trimmed.slice(0, trimmed.length - blockId.length);

	const peeled = peelFields(body);
	const fieldsStart = peeled[peeled.length - 1]?.index ?? body.length;

	let tailStart = fieldsStart;
	while (tailStart > 0 && /\s/.test(body.charAt(tailStart - 1))) tailStart--;
	const head = body.slice(0, tailStart);
	const marks = trailingMarks(head);
	const title = head.slice(0, head.length - marks.length);
	const tail = body.slice(tailStart) + blockId + trailing;
	const end = REPEAT_FIELD.test(tail) ? endOf(title) : '';
	return { before, status, afterStatus, title: title.slice(0, title.length - end.length), end, marks, tail };
}

// The `🔚` field at the end of `title`, with the spaces before it, or '' when there is none. The
// field is the title's last run of non-spaces, either starting with `🔚` itself or after a `🔚` run
// of its own and spaces; at least one space must come before the `🔚`. Walking back from the end,
// not a pattern, keeps a long run of spaces or of `🔚` linear.
export function endOf(title: string): string {
	const lastRun = findRunStart(title, title.length, (char) => !/\s/.test(char));
	if (lastRun === title.length) return '';
	const separateMark = separateMarkBefore(title, lastRun);
	const separateField = separateMark === null ? '' : withSpacesBefore(title, separateMark);
	if (separateField !== '') return separateField;
	const startsWithMark = title.startsWith(END_MARK, lastRun) && title.length - lastRun > END_MARK.length;
	return startsWithMark ? withSpacesBefore(title, lastRun) : '';
}

// Where a run made of just `🔚`, with or without U+FE0F, ends at the spaces before `runStart`; null if none.
function separateMarkBefore(title: string, runStart: number): number | null {
	const gapStart = findRunStart(title, runStart, isSpace);
	if (gapStart === runStart) return null;
	for (const mark of [`${END_MARK}\uFE0F`, END_MARK]) {
		if (gapStart >= mark.length && title.startsWith(mark, gapStart - mark.length)) return gapStart - mark.length;
	}
	return null;
}

// `title` from the spaces before `at`, or '' when none precedes it.
function withSpacesBefore(title: string, at: number): string {
	const start = findRunStart(title, at, isSpace);
	return start === at ? '' : title.slice(start);
}

// Whitespace between fields is skipped while matching, as Tasks does after each field. The fields
// come right to left, each from its match's start (a tag's includes the space before it) to its end.
function peelFields(body: string): { index: number; end: number }[] {
	const peeled: { index: number; end: number }[] = [];
	let fieldsStart = body.length;
	for (let matched = true; matched; ) {
		const visible = body.slice(0, fieldsStart).trimEnd();
		matched = false;
		for (const pattern of TRAILING_FIELDS) {
			const found = pattern.exec(visible);
			if (found) {
				peeled.push({ index: found.index, end: found.index + found[0].length });
				fieldsStart = found.index;
				matched = true;
				break;
			}
		}
	}
	return peeled;
}

/** The tail's fields and tags, and the block ID and trailing whitespace after them. */
export function splitTail(tail: string): { fields: string; end: string } {
	const trimmed = tail.trimEnd();
	const blockId = BLOCK_ID_PATTERN.exec(trimmed)?.[0] ?? '';
	const fields = trimmed.slice(0, trimmed.length - blockId.length);
	return { fields, end: tail.slice(fields.length) };
}

/** The spans of the fields `parseItemLine` peels off `fields`, left to right, without the whitespace between them. */
export function tailFields(fields: string): { from: number; to: number }[] {
	return peelFields(fields)
		.map(({ index, end }) => ({ from: index + (/\s/.test(fields.charAt(index)) ? 1 : 0), to: end }))
		.reverse();
}

export function joinItemLine(p: ItemLineParts): string {
	return p.before + p.status + p.afterStatus + p.title + p.end + p.marks + p.tail;
}

export function isDoneStatus(status: string): boolean {
	return status !== ' ';
}

export function formatStamp(d: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `✔ ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function tickLine(text: string, now: Date): string {
	const parts = parseItemLine(text);
	if (!parts) return text;
	// A hand-typed ✔ after the Tasks fields reads as a mark and leaves the fields in the title;
	// that heals on untick.
	// A leftover ✅ goes too, as a leftover ✔ does, or archiving would count it as this tick.
	const marks = ` ${formatStamp(now)}`;
	const tail = withoutDoneDates(parts.tail);
	// With no title, the tail gets the space untick takes back even when it has one of its own.
	const gap = parts.title + parts.end === '' && /^\s/.test(parts.tail) ? ' ' : '';
	return joinItemLine({ ...parts, status: 'x', marks, tail: gap + spaced(parts.title + parts.end + marks, tail) });
}

export function untickLine(text: string): string {
	const parts = parseItemLine(text);
	if (!parts) return text;
	// Tasks' own untick removes its ✅ as well, so ours does too.
	const tail = withoutDoneDates(parts.tail);
	// With no title, the space tickLine put before the tail follows `] `, so it goes with the mark.
	const tickedSpace = parts.title + parts.end === '' && parts.marks !== '' && tail.startsWith(' ');
	return joinItemLine({ ...parts, status: ' ', marks: '', tail: tickedSpace ? tail.slice(1) : tail });
}

// A tick of an open line, or an untick of a done one, as a box does it.
export function toggleLine(text: string, now: Date): string {
	const parts = parseItemLine(text);
	return parts && isDoneStatus(parts.status) ? untickLine(text) : tickLine(text, now);
}

export function setTitle(text: string, title: string): string {
	const parts = parseItemLine(text);
	if (!parts) return text;
	const marks = isDoneStatus(parts.status) ? collapseMarks(parts.marks) : '';
	return joinItemLine({ ...parts, title, marks, tail: spaced(title + parts.end + marks, parts.tail) });
}

// Each ✅ field goes with the spaces before it.
function withoutDoneDates(tail: string): string {
	let kept = '';
	let copied = 0;
	for (const field of tail.matchAll(DONE_DATE_FIELD)) {
		kept += tail.slice(copied, findRunStart(tail, field.index, isSpace));
		copied = field.index + field[0].length;
	}
	return kept + tail.slice(copied);
}

// The run of ✔ marks at the end of `head`, each with the spaces before it, read from the end.
function trailingMarks(head: string): string {
	let start = head.length;
	for (;;) {
		const at = head.lastIndexOf('✔', start - 1);
		MARK_AT.lastIndex = at;
		const mark = at < 0 ? null : MARK_AT.exec(head);
		if (!mark || at + mark[0].length !== start) break;
		const spacesStart = findRunStart(head, at, isSpace);
		if (spacesStart === at) break;
		start = spacesStart;
	}
	return head.slice(start);
}

/** Where the run of characters that pass `isRunChar` and end at `end` starts; `end` when there are none. */
export function findRunStart(text: string, end: number, isRunChar: (char: string) => boolean): number {
	// Scans back, so a long run costs linear time, unlike a pattern that starts with the run.
	let start = end;
	while (start > 0 && isRunChar(text.charAt(start - 1))) start--;
	return start;
}

const isSpace = (char: string) => char === ' ';

// Tasks needs no space before an emoji, so a tail can start without one. Once something stands
// before it, a gap keeps the first field from running into the title or the mark.
function spaced(head: string, tail: string): string {
	return head !== '' && tail !== '' && !/^\s/.test(tail) ? ` ${tail}` : tail;
}

// The time a ✔ or ✅ mark counts as done: its own time, or the end of its day when it has none.
// null when the date or time doesn't exist (month 13, 25:99). A time the clock skipped, as when
// summer time starts, is the moment the clock showed then, an hour later.
export function markTime(mark: string): Date | null {
	const m = MARK_TIME_PATTERN.exec(mark);
	if (!m) return null;
	const [y, mo, d, h, mi] = (m[1] ? [m[1], m[2], m[3], m[4], m[5]] : [m[6], m[7], m[8]]).map(
		(n) => (n === undefined ? undefined : Number(n)),
	) as [number, number, number, number | undefined, number | undefined];
	// `new Date(y, …)` reads a year from 0 to 99 as 1900 to 1999, so set the year on its own.
	const date = new Date(0);
	date.setFullYear(y, mo - 1, d);
	if (h === undefined || mi === undefined) date.setHours(23, 59, 59, 999);
	else date.setHours(h, mi, 0, 0);
	const exists =
		date.getFullYear() === y &&
		date.getMonth() === mo - 1 &&
		date.getDate() === d &&
		(h === undefined || mi === undefined || (h < 24 && mi < 60));
	return exists ? date : null;
}

function collapseMarks(marks: string): string {
	const found = [...marks.matchAll(ONE_MARK_PATTERN)].map((m) => m[0]);
	if (found.length < 2) return marks;
	let earliest = found[0] as string;
	let earliestTime = markTime(earliest);
	for (const mark of found.slice(1)) {
		const time = markTime(mark);
		if (time && (!earliestTime || time < earliestTime)) {
			earliest = mark;
			earliestTime = time;
		}
	}
	return ` ${earliest}`;
}
