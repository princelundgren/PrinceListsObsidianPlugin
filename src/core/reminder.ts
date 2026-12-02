import { parseItemLine, splitTail, tailFields } from './item-line';
import { removeTailFields } from './tag-edit';
import { dayLabel, isRealDay, setWhen, whenOf } from './when';

/** An item's `⏰` field: the day as `YYYY-MM-DD`, the time as `HH:mm`, or null for a date-only field. */
export interface Reminder {
	day: string;
	time: string | null;
}

/** The time a reminder with a date only counts at. */
export const DEFAULT_REMINDER_TIME = '09:00';

/** The hours the default reminder time can be: `00:00` to `23:00`. */
export const REMINDER_TIMES: readonly string[] = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);

/** `stored` when it is one of `REMINDER_TIMES`, else `DEFAULT_REMINDER_TIME`. */
export function reminderTimeOf(stored: unknown): string {
	return REMINDER_TIMES.find((time) => time === stored) ?? DEFAULT_REMINDER_TIME;
}

const MARK = '⏰';
const REMINDER_FIELD = /^⏰️? *(\d{4}-\d{2}-\d{2})(?: (\d{2}):(\d{2}))?$/;

/** The first `⏰` field in `line`'s tail, or null when there is none or its day or time doesn't exist. */
export function reminderOf(line: string): Reminder | null {
	const parts = parseItemLine(line);
	if (!parts) return null;
	const { fields } = splitTail(parts.tail);
	for (const { from, to } of tailFields(fields)) {
		const found = REMINDER_FIELD.exec(fields.slice(from, to));
		if (!found) continue;
		const [, day = '', hours, minutes] = found;
		const time = hours === undefined ? null : `${hours}:${minutes}`;
		const exists = isRealDay(day) && (hours === undefined || (Number(hours) < 24 && Number(minutes) < 60));
		return exists ? { day, time } : null;
	}
	return null;
}

/**
 * `line` with `reminder` as its only `⏰` field: the first field's place is kept, the others go as
 * `removeTag` removes a tag, and a line with none gets one at the start of its trailing fields.
 * null removes them all.
 */
export function setReminder(line: string, reminder: Reminder | null): string {
	const parts = parseItemLine(line);
	if (!parts) return line;
	const isReminder = (field: string) => REMINDER_FIELD.test(field);
	if (reminder === null) return removeTailFields(line, isReminder);

	const { fields, end } = splitTail(parts.tail);
	const field = `${MARK} ${reminderText(reminder)}`;
	const first = tailFields(fields).find(({ from, to }) => isReminder(fields.slice(from, to)));
	let written: string;
	if (first) {
		written = fields.slice(0, first.from) + field + fields.slice(first.to) + end;
	} else if (fields === '') {
		const isFirst = (parts.title + parts.end + parts.marks).length === 0;
		written = (isFirst ? '' : ' ') + field + end;
	} else {
		const gap = /^\s*/.exec(fields)?.[0] ?? '';
		written = `${gap}${field} ${fields.slice(gap.length)}${end}`;
	}
	const withField = line.slice(0, line.length - parts.tail.length) + written;
	let seen = 0;
	return removeTailFields(withField, (each) => isReminder(each) && ++seen > 1);
}

/** `setWhen(line, day)`, with a `⏰` that reads put on `day` too, keeping its time or its having none. */
export function moveWhen(line: string, day: string): string {
	const reminder = reminderOf(line);
	const moved = setWhen(line, day);
	return reminder === null ? moved : setReminder(moved, { ...reminder, day });
}

/** A time input's value as `HH:mm`, or null for an empty one or one that isn't a time of day. */
export function timeFromInput(value: string): string | null {
	const found = /^(\d{2}):(\d{2})$/.exec(value);
	return found && Number(found[1]) < 24 && Number(found[2]) < 60 ? value : null;
}

/**
 * `line` with its `⏰` at `time`: a valid one keeps its day, else a new one goes on the When's day.
 * A line with neither stays as it is.
 */
export function setTime(line: string, time: string): string {
	const day = reminderOf(line)?.day ?? whenOf(line);
	return day === null ? line : setReminder(line, { day, time });
}

/** The value as the file writes it: `2026-12-04 09:00`, or `2026-12-04` with no time. */
export function reminderText({ day, time }: Reminder): string {
	return time === null ? day : `${day} ${time}`;
}

/** The reminder's time, or `defaultTime` for a date-only one. */
export function timeOf({ time }: Reminder, defaultTime: string): string {
	return time ?? defaultTime;
}

/** `time`, `HH:mm`, as `language`'s clock writes it. */
export function formatTime(time: string, language: string): string {
	const [hours = 0, minutes = 0] = time.split(':').map(Number);
	const at = Date.UTC(1970, 0, 1, hours, minutes);
	return new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(at);
}

/** What a row shows for a reminder: its time alone on the When's day, else its day and the time. */
export function reminderLabel(reminder: Reminder, when: string | null, today: string, language: string, defaultTime: string): string {
	const time = formatTime(timeOf(reminder, defaultTime), language);
	return reminder.day === when ? time : `${dayLabel(reminder.day, today, language)} ${time}`;
}
