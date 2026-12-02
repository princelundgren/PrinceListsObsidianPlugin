import { describe, expect, test } from 'vitest';
import { tickLine, untickLine } from '../../src/core/item-line';
import { moveWhen, reminderLabel, reminderOf, reminderTimeOf, setReminder, setTime, timeFromInput, type Reminder } from '../../src/core/reminder';
import { setStar, setTitleKeepingStar } from '../../src/core/star';
import { addTag, removeTag } from '../../src/core/tag-edit';
import { whenOf } from '../../src/core/when';

describe('reminderOf', () => {
	test.each<[string, Reminder]>([
		['- [ ] a ⏰ 2026-12-04 09:00', { day: '2026-12-04', time: '09:00' }],
		['- [ ] a ⏰️ 2026-12-04 09:00 ⏳ 2026-12-04', { day: '2026-12-04', time: '09:00' }],
		['- [ ] a ⏰ 2026-12-04', { day: '2026-12-04', time: null }],
		['- [ ] a 📅 2026-12-04 ⏰ 2026-12-03 18:00 #shop ^id', { day: '2026-12-03', time: '18:00' }],
		['- [x] Water 🔚 3x ✔ 2026-12-01 08:10 ⏰ 2026-12-02 09:00 🔁 every day ⏳ 2026-12-02', { day: '2026-12-02', time: '09:00' }],
		['- [ ] a ⏰ 2026-12-04 09:00 ⏰ 2026-12-05 10:00', { day: '2026-12-04', time: '09:00' }],
		['- [ ] a ^id ⏰ 2026-12-04 09:00', { day: '2026-12-04', time: '09:00' }],
		['- [ ] a ⏳ 2026-12-04⏰ 2026-12-04 09:00', { day: '2026-12-04', time: '09:00' }],
	])('reads %s', (line, reminder) => expect(reminderOf(line)).toEqual(reminder));

	test('a glued reminder keeps the When before it from reading', () => expect(whenOf('- [ ] a ⏳ 2026-12-04⏰ 2026-12-04 09:00')).toBeNull());

	test.each(['- [ ] a', '- [ ] a ⏰ 2026-02-30 09:00', '- [ ] a ⏰ 2026-12-04 25:99', '- [ ] a ⏰ 2026-12-04 9:00', '- [ ] a ⏰ 2026-02-30 09:00 ⏰ 2026-12-04 09:00', 'a ⏰ 2026-12-04'])(
		'finds none in %s',
		(line) => expect(reminderOf(line)).toBeNull(),
	);
});

describe('setReminder', () => {
	const at = { day: '2026-12-04', time: '09:00' };
	test.each<[string, Reminder | null, string]>([
		['- [ ] a', at, '- [ ] a ⏰ 2026-12-04 09:00'],
		['- [ ] ', at, '- [ ] ⏰ 2026-12-04 09:00'],
		['- [ ] a ^id', at, '- [ ] a ⏰ 2026-12-04 09:00 ^id'],
		['- [ ] a  ', at, '- [ ] a ⏰ 2026-12-04 09:00  '],
		['- [ ] a ⏳ 2026-12-04 #shop ^id', at, '- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04 #shop ^id'],
		['- [x] Water 🔚 3x ✔ 2026-12-01 08:10 🔁 every day ⏳ 2026-12-02', at, '- [x] Water 🔚 3x ✔ 2026-12-01 08:10 ⏰ 2026-12-04 09:00 🔁 every day ⏳ 2026-12-02'],
		['- [ ] a 📅 2026-12-04 ⏰ 2026-12-03 18:00 #shop', at, '- [ ] a 📅 2026-12-04 ⏰ 2026-12-04 09:00 #shop'],
		['- [ ] a ⏰ 2026-02-30 09:00 ⏰ 2026-12-05 10:00', at, '- [ ] a ⏰ 2026-12-04 09:00'],
		['- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04', null, '- [ ] a ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-12-04 09:00', null, '- [ ] a'],
		['- [ ] ⏳ 2026-12-04', at, '- [ ] ⏰ 2026-12-04 09:00 ⏳ 2026-12-04'],
		['- [ ] ⏰ 2026-12-04 09:00 ⏳ 2026-12-04', null, '- [ ] ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-12-04 09:00⏳ 2026-12-04', null, '- [ ] a ⏳ 2026-12-04'],
		['- [ ] a ^id ⏰ 2026-12-03 18:00', at, '- [ ] a ^id ⏰ 2026-12-04 09:00'],
	])('%s with %o', (line, reminder, written) => expect(setReminder(line, reminder)).toBe(written));
});

describe('reminderLabel', () => {
	const today = '2026-12-01';
	test('the time alone on the When', () => expect(reminderLabel({ day: '2026-12-04', time: '18:05' }, '2026-12-04', today, 'en-GB', '09:00')).toBe('18:05'));
	test('the default time for a date', () => expect(reminderLabel({ day: '2026-12-04', time: null }, '2026-12-04', today, 'de', '09:00')).toBe('9:00'));
	test('the day too on another day', () => expect(reminderLabel({ day: '2026-12-02', time: '18:05' }, '2026-12-04', today, 'en-GB', '09:00')).toBe('Tomorrow 18:05'));
	test('the day with no When', () => expect(reminderLabel({ day: '2026-12-03', time: '18:05' }, null, today, 'en-GB', '09:00')).toBe('Thursday 18:05'));
});

describe('a line with a reminder keeps the field', () => {
	const line = '- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04';
	test('through a tick and an untick', () => {
		const ticked = tickLine(line, new Date(2026, 11, 1, 8, 10));
		expect(ticked).toBe('- [x] a ✔ 2026-12-01 08:10 ⏰ 2026-12-04 09:00 ⏳ 2026-12-04');
		expect(untickLine(ticked)).toBe(line);
	});
	test('through a star', () => expect(setStar(line, true)).toBe('- [ ] a ⭐ ⏰ 2026-12-04 09:00 ⏳ 2026-12-04'));
	test('through a new title', () => expect(setTitleKeepingStar(line, 'b')).toBe('- [ ] b ⏰ 2026-12-04 09:00 ⏳ 2026-12-04'));
	test('through adding and removing a tag', () => {
		const tagged = addTag(line, 'shop');
		expect(tagged).toBe('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04 #shop');
		expect(removeTag(tagged, 'shop')).toBe(line);
	});
});

describe('moveWhen', () => {
	test.each<[string, string, string]>([
		['- [ ] a ⏰ 2026-12-04 18:00 ⏳ 2026-12-04', '2026-12-10', '- [ ] a ⏰ 2026-12-10 18:00 ⏳ 2026-12-10'],
		['- [ ] a ⏰ 2026-12-31 09:00 ⏳ 2026-12-31', '2027-01-02', '- [ ] a ⏰ 2027-01-02 09:00 ⏳ 2027-01-02'],
		['- [ ] a ⏰ 2026-12-03 18:00 ⏳ 2026-12-04', '2026-12-10', '- [ ] a ⏰ 2026-12-10 18:00 ⏳ 2026-12-10'],
		['- [ ] a ⏰ 2026-12-04 ⏳ 2026-12-04', '2026-12-05', '- [ ] a ⏰ 2026-12-05 ⏳ 2026-12-05'],
		['- [ ] a ⏰ 2026-12-03 18:00', '2026-12-10', '- [ ] a ⏰ 2026-12-10 18:00 ⏳ 2026-12-10'],
		['- [ ] a ⏰ 2026-02-30 18:00 ⏳ 2026-12-04', '2026-12-10', '- [ ] a ⏰ 2026-02-30 18:00 ⏳ 2026-12-10'],
		['- [ ] a ⏳ 2026-12-04', '2026-12-10', '- [ ] a ⏳ 2026-12-10'],
	])('%s to %s', (line, day, moved) => expect(moveWhen(line, day)).toBe(moved));
});

describe('reminderTimeOf', () => {
	test.each(['00:00', '09:00', '23:00'])('keeps %s', (time) => expect(reminderTimeOf(time)).toBe(time));
	test.each([undefined, 9, '9:00', '09:30', '24:00'])('the default for %j', (stored) => expect(reminderTimeOf(stored)).toBe('09:00'));
});

describe('timeFromInput', () => {
	test.each(['00:00', '18:05', '23:59'])('reads %s', (value) => expect(timeFromInput(value)).toBe(value));
	test.each(['', '9:00', '24:00', '18:05:30', '18:60'])('reads none from %j', (value) => expect(timeFromInput(value)).toBeNull());
});

describe('setTime', () => {
	test.each<[string, string, string]>([
		['- [ ] a ⏳ 2026-12-04', '09:00', '- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04', '18:30', '- [ ] a ⏰ 2026-12-04 18:30 ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-12-04 ⏳ 2026-12-04', '18:00', '- [ ] a ⏰ 2026-12-04 18:00 ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-02-30 09:00 ⏳ 2026-12-04', '18:30', '- [ ] a ⏰ 2026-12-04 18:30 ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-12-03 18:00', '07:30', '- [ ] a ⏰ 2026-12-03 07:30'],
		['- [ ] a', '09:00', '- [ ] a'],
	])('%s at %s', (line, time, set) => expect(setTime(line, time)).toBe(set));
});
