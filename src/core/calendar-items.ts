import { isDoneStatus, parseItemLine } from './item-line';
import { splitLines, type Line } from './lines';
import { parseList } from './parse';
import { reminderOf } from './reminder';
import { nextRepeatLine } from './repeat-line';
import { splitStar } from './star';
import { daysFrom, whenOf } from './when';

export const EVENT_ID_PREFIX = 'pl1-';
const UNTITLED_SUMMARY = 'Untitled item';

export interface DesiredEvent {
	id: string;
	summary: string;
	day: string;
	time: string;
	atDefaultHour: boolean;
	description: string;
	pastDays: number;
}

export interface ExtractCalendarItemsParams {
	filePath: string;
	text: string;
	contentStart: number;
	defaultHour: string;
	calendarId: string;
	vaultName: string;
	today: string;
	hash: (input: string) => Promise<string>;
}

/** Canonical pre-hash input for a `pl1-` event ID, joining fields with NUL. */
export function eventIdInput(calendarId: string, filePath: string, plainTitle: string, occurrence: number): string {
	return `${calendarId}\0${filePath}\0${plainTitle}\0${occurrence}`;
}

/**
 * Extracts every calendar reminder a list file asks for: open items with a valid `⏰` or `When`,
 * plus ticked repeating items projected to their next repeat without modifying the file.
 */
export async function extractCalendarItems(params: ExtractCalendarItemsParams): Promise<DesiredEvent[]> {
	const { filePath, text, contentStart, defaultHour, calendarId, vaultName, today, hash } = params;
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const description = `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(filePath)}`;
	const seenTitles = new Map<string, number>();
	const events: DesiredEvent[] = [];

	for (const section of model.sections) {
		for (const item of section.items) {
			const line = (lines[item.titleLine] as Line).text;
			const parts = parseItemLine(line);
			if (!parts) continue;

			const plainTitle = splitStar(parts.title).plain;
			const occurrence = seenTitles.get(plainTitle) ?? 0;
			seenTitles.set(plainTitle, occurrence + 1);

			const effectiveLine = isDoneStatus(parts.status) ? nextRepeatLine(line) : line;
			if (effectiveLine === null) continue;

			const schedule = alertScheduleOf(effectiveLine, defaultHour);
			if (schedule === null) continue;

			const digest = (await hash(eventIdInput(calendarId, filePath, plainTitle, occurrence))).toLowerCase();
			events.push({
				id: `${EVENT_ID_PREFIX}${digest}`,
				summary: plainTitle.trim() === '' ? UNTITLED_SUMMARY : plainTitle,
				day: schedule.day,
				time: schedule.time,
				atDefaultHour: schedule.atDefaultHour,
				description,
				pastDays: daysFrom(schedule.day, today),
			});
		}
	}

	return events;
}

function alertScheduleOf(line: string, defaultHour: string): { day: string; time: string; atDefaultHour: boolean } | null {
	const reminder = reminderOf(line);
	if (reminder !== null) {
		return reminder.time === null
			? { day: reminder.day, time: defaultHour, atDefaultHour: true }
			: { day: reminder.day, time: reminder.time, atDefaultHour: false };
	}
	const when = whenOf(line);
	return when === null ? null : { day: when, time: defaultHour, atDefaultHour: true };
}
