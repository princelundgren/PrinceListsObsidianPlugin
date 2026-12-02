import { expect, test } from 'vitest';
import { formatTime } from '../../src/core/reminder';
import { typedTime } from '../../src/core/typed-time';

test.each([
	['18:30', '18:30'],
	['1830', '18:30'],
	['18.30', '18:30'],
	['9', '09:00'],
	['09', '09:00'],
	['930', '09:30'],
	['0930', '09:30'],
	['0', '00:00'],
	['23:59', '23:59'],
	['6:30pm', '18:30'],
	['6pm', '18:00'],
	['6:30 PM', '18:30'],
	['6:30 p.m.', '18:30'],
	['6 AM', '06:00'],
	['12am', '00:00'],
	['12:15 am', '00:15'],
	['12pm', '12:00'],
	['  7:05  ', '07:05'],
])('reads %j as %s', (typed, time) => {
	expect(typedTime(typed, 'en')).toBe(time);
});

test.each(['', '   ', '25:00', '24:00', '12:60', '2400', '13pm', '0am', '6:3', '18:300', '12345', 'noon', '6:30 xm', '6 pmm', '-1', '1 8:30'])('reads %j as nothing', (typed) => {
	expect(typedTime(typed, 'en')).toBeNull();
});

// Every minute of the day, as the field shows it, reads back as itself: a 12-hour clock with a
// narrow no-break space, a dot, a day period before the time, and Persian digits among them.
test.each(['en', 'de', 'fi', 'ko', 'zh-TW', 'ar', 'fa', 'hi', 'ja'])("reads back every time as %s's clock writes it", (language) => {
	const misread: string[] = [];
	for (let minutes = 0; minutes < 24 * 60; minutes++) {
		const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
		if (typedTime(formatTime(time, language), language) !== time) misread.push(time);
	}
	expect(misread).toEqual([]);
});
