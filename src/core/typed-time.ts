import { formatTime } from './reminder';

// Hours and minutes with a colon or a dot between them, or one to four digits alone, then an optional
// am or pm, with or without dots.
const LOOSE_TIME = /^(?:(\d{1,2})[:.](\d{2})|(\d{1,4}))(?: ?([ap])\.? ?m\.?)?$/;

/**
 * The time `typed` names, as `HH:MM`, or null when it names none. It reads `18:30`, `18.30`, `1830`,
 * `930` and `9`, each with an optional am or pm (`6:30pm`, `6 PM`, `6:30 p.m.`), and whatever
 * `formatTime` writes in `language`'s clock.
 */
export function typedTime(typed: string, language: string): string | null {
	const text = typed.trim().replace(/\s+/g, ' ').toLowerCase();
	if (text === '') return null;
	return looseTime(text) ?? clockTime(text, language);
}

function looseTime(text: string): string | null {
	const found = LOOSE_TIME.exec(text);
	if (!found) return null;
	const [, hoursPart, minutesPart, digits, period] = found;
	let hours: number;
	let minutes: number;
	if (digits === undefined) {
		hours = Number(hoursPart);
		minutes = Number(minutesPart);
	} else {
		// Up to two digits are the hour; three or four end with the minutes.
		const split = digits.length <= 2 ? digits.length : digits.length - 2;
		hours = Number(digits.slice(0, split));
		minutes = Number(digits.slice(split) || '0');
	}
	if (period !== undefined) {
		if (hours < 1 || hours > 12) return null;
		hours = (hours % 12) + (period === 'p' ? 12 : 0);
	}
	return hours < 24 && minutes < 60 ? clock(hours, minutes) : null;
}

// Each language's clock: every minute of the day as `formatTime` writes it, in the same spacing and
// case as the text it is compared with, made once per language.
const clockTimes = new Map<string, Map<string, string>>();

function clockTime(text: string, language: string): string | null {
	let times = clockTimes.get(language);
	if (!times) {
		times = new Map();
		for (let minute = 0; minute < 24 * 60; minute++) {
			const time = clock(Math.floor(minute / 60), minute % 60);
			times.set(formatTime(time, language).replace(/\s+/g, ' ').toLowerCase(), time);
		}
		clockTimes.set(language, times);
	}
	return times.get(text) ?? null;
}

function clock(hours: number, minutes: number): string {
	return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
