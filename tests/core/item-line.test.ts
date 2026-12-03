import process from 'node:process';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
	TASKS_SIGNIFIERS,
	tailFields,
	formatStamp,
	isDoneStatus,
	joinItemLine,
	markTime,
	parseItemLine,
	setTitle,
	tickLine,
	untickLine,
} from '../../src/core/item-line';
import { isStarred } from '../../src/core/star';

const now = new Date(2026, 9, 20, 23, 55);
const STAMP = '✔ 2026-10-20 23:55';
const VS16 = '\uFE0F';

describe('tickLine', () => {
	test.each([
		['- [ ] cutting board', `- [x] cutting board ${STAMP}`],
		[
			'- [ ] storage boxes ⏳ 2026-10-21 📅 2026-10-30 #shop ^abc123',
			`- [x] storage boxes ${STAMP} ⏳ 2026-10-21 📅 2026-10-30 #shop ^abc123`,
		],
		['* [ ] a 🔼', `* [x] a ${STAMP} 🔼`],
		['- [ ] a ✔ 2026-10-19 10:00', `- [x] a ${STAMP}`],
		// Beyond the table: rules the design states.
		['- [ ] a 📅 2026-10-30', `- [x] a ${STAMP} 📅 2026-10-30`],
		[`- [ ] a 📅${VS16} 2026-10-30`, `- [x] a ${STAMP} 📅${VS16} 2026-10-30`],
		[`- [ ] a 🔼${VS16} 📅 2026-10-30`, `- [x] a ${STAMP} 🔼${VS16} 📅 2026-10-30`],
		['- [ ] a📅 2026-10-30', `- [x] a ${STAMP} 📅 2026-10-30`],
		['- [ ] a #x 📅 2026-10-30 #y', `- [x] a ${STAMP} #x 📅 2026-10-30 #y`],
		['- [ ] buy #milk', `- [x] buy ${STAMP} #milk`],
		['- [ ] a 🔁 every week 📅 2026-10-30', `- [x] a ${STAMP} 🔁 every week 📅 2026-10-30`],
		['- [ ] a ✔ nonsense', `- [x] a ✔ nonsense ${STAMP}`],
		['- [ ] a ^id', `- [x] a ${STAMP} ^id`],
		['- [ ] a ✅ 2026-10-01', `- [x] a ${STAMP}`],
		['- [ ] a ✅ 2026-10-01 📅 2026-10-30', `- [x] a ${STAMP} 📅 2026-10-30`],
		['- [ ] a 🔁 every week ✅ 2026-10-01 📅 2026-10-30', `- [x] a ${STAMP} 🔁 every week 📅 2026-10-30`],
	])('%s', (input, expected) => {
		expect(tickLine(input, now)).toBe(expected);
	});

	test.each([
		['🔺'],
		['⏫'],
		['🔼'],
		['🔽'],
		['⏬'],
		['🛫 2026-10-01'],
		['➕ 2026-10-01'],
		['⏳ 2026-10-01'],
		['⌛ 2026-10-01'],
		['📅 2026-10-01'],
		['📆 2026-10-01'],
		['🗓 2026-10-01'],
		['❌ 2026-10-01'],
		['🔁 every week'],
		['🔁 every 2 weeks on Monday!'],
		['🏁 delete'],
		['🆔 abc'],
		['⛔ a, b'],
		['⛔ a,b-1_c'],
		[`🛫${VS16} 2026-10-01`],
		[`🔁${VS16} every week`],
		[`🆔${VS16} abc`],
	])('puts ✔ before the field %s', (field) => {
		expect(tickLine(`- [ ] t ${field}`, now)).toBe(`- [x] t ${STAMP} ${field}`);
	});

	test.each([
		['- [ ] a 📅 2026-10-30 ^id ', `- [x] a ${STAMP} 📅 2026-10-30 ^id `],
		['- [ ] a   ', `- [x] a ${STAMP}   `],
		['- [ ] a 🔼 ', `- [x] a ${STAMP} 🔼 `],
		['- [ ] #milk', `- [x] ${STAMP.padStart(STAMP.length + 1)} #milk`],
		['- [ ] 📅 2026-10-30', `- [x] ${STAMP.padStart(STAMP.length + 1)} 📅 2026-10-30`],
		// The tail's own leading space stays, so an untick can tell it from the one tick adds.
		['- [ ]  📅 2026-10-30', `- [x] ${STAMP.padStart(STAMP.length + 1)}  📅 2026-10-30`],
	])('trailing whitespace and empty titles: %s', (input, expected) => {
		expect(tickLine(input, now)).toBe(expected);
	});

	test('leaves a line that is not a task line alone', () => {
		expect(tickLine('- bullet', now)).toBe('- bullet');
	});
});

describe('a tick and an untick of an item with a leftover ✅', () => {
	test.each([
		['- [ ] ✅ 2026-10-01 📅 2026-10-30', '- [ ] 📅 2026-10-30'],
		['- [ ] ✅ 2026-10-01 #t', '- [ ] #t'],
		['- [ ] a ✅ 2026-10-01 📅 2026-10-30', '- [ ] a 📅 2026-10-30'],
	])('%s', (line, expected) => {
		expect(untickLine(tickLine(line, now))).toBe(expected);
	});
});

describe('untickLine', () => {
	test.each([
		[`- [x] a ${STAMP} ✅ 2026-10-20 📅 2026-10-30`, '- [ ] a 📅 2026-10-30'],
		['- [X] a', '- [ ] a'],
		[`- [x] a ${STAMP}`, '- [ ] a'],
		[`- [x] a ${STAMP} 📅 2026-10-30 ✅ 2026-10-20`, '- [ ] a 📅 2026-10-30'],
		['- [x] a ✔ 2026-10-20 10:00 ', '- [ ] a '],
		['- [x]  ✔ 2026-10-20 10:00 ⏳ 2026-10-30', '- [ ] ⏳ 2026-10-30'],
		['- [x]  📅 2026-10-30', '- [ ]  📅 2026-10-30'],
	])('%s', (input, expected) => {
		expect(untickLine(input)).toBe(expected);
	});
	test.each(['- [ ] ⏳ 2026-10-30', '- [ ] 📅 2026-11-01', '- [ ] ', '- [ ]  📅 2026-11-14', '- [ ]  '])('a tick and an untick of %s give it back', (line) => {
		expect(untickLine(tickLine(line, new Date(2026, 9, 28, 10, 0)))).toBe(line);
	});
});

describe('setTitle', () => {
	test('drops a leftover mark on an open line', () => {
		expect(setTitle('- [ ] a ✔ 2026-10-19 10:00 📅 2026-10-30', 'b')).toBe('- [ ] b 📅 2026-10-30');
	});
	test('keeps the earliest of doubled marks', () => {
		expect(setTitle('- [x] a ✔ 2026-10-20 09:07 ✔ 2026-10-20 09:00', 'b')).toBe(
			'- [x] b ✔ 2026-10-20 09:00',
		);
	});
	test('counts a date-only mark as the end of its day', () => {
		expect(setTitle('- [x] a ✔ 2026-10-20 ✔ 2026-10-20 23:59', 'b')).toBe(
			'- [x] b ✔ 2026-10-20 23:59',
		);
	});
	test('keeps the earliest readable mark, and a date-only mark counts as the end of its day', () => {
		expect(setTitle('- [x] a ✔ 2026-10-20 ✔ 2026-10-20 09:00', 'b')).toBe(
			'- [x] b ✔ 2026-10-20 09:00',
		);
	});
	test('skips unreadable marks, and keeps the first when none is readable', () => {
		expect(setTitle('- [x] a ✔ 2026-13-01 10:00 ✔ 2026-10-20 09:00', 'b')).toBe(
			'- [x] b ✔ 2026-10-20 09:00',
		);
		expect(setTitle('- [x] a ✔ 2026-10-20 25:99 ✔ 2026-13-01', 'b')).toBe(
			'- [x] b ✔ 2026-10-20 25:99',
		);
	});
	test('keeps a mark when the line has trailing whitespace', () => {
		expect(setTitle('- [x] a ✔ 2026-10-20 10:00 ', 'b')).toBe('- [x] b ✔ 2026-10-20 10:00 ');
	});
	test.each([
		['- [ ] #milk', '- [ ] b #milk'],
		['- [ ] #milk 📅 2026-10-30', '- [ ] b #milk 📅 2026-10-30'],
		['- [ ] 📅 2026-10-30', '- [ ] b 📅 2026-10-30'],
		['- [ ] a📅 2026-10-30', '- [ ] b 📅 2026-10-30'],
	])('puts a gap between the new title and a tail that starts the line: %s', (input, expected) => {
		expect(setTitle(input, 'b')).toBe(expected);
	});
	test('an empty title leaves no stray gap', () => {
		expect(setTitle('- [ ] a #milk', '')).toBe('- [ ]  #milk');
	});
	test('keeps a single mark, tail and block ID as they were', () => {
		expect(setTitle('- [x] a ✔ 2026-10-20 09:00 ⏳ 2026-10-21 #t ^id', 'b')).toBe(
			'- [x] b ✔ 2026-10-20 09:00 ⏳ 2026-10-21 #t ^id',
		);
	});
});

describe('parseItemLine', () => {
	test('peels a reminder into the tail', () => {
		const parts = parseItemLine('- [ ] Call ⏰ 2026-12-04 09:00 📅 2026-12-04');
		expect(parts?.title).toBe('Call');
		expect(parts?.tail).toBe(' ⏰ 2026-12-04 09:00 📅 2026-12-04');
	});
	test('accepts U+FE0F after ✔', () => {
		const parts = parseItemLine(`- [ ] a ✔${VS16} 2026-10-20 10:00`);
		expect(parts?.marks).toBe(` ✔${VS16} 2026-10-20 10:00`);
		expect(parts?.title).toBe('a');
	});
	test('splits every part', () => {
		expect(parseItemLine('12. [x] t ✔ 2026-10-20 09:00 📅 2026-10-30 ^id')).toEqual({
			before: '12. [',
			status: 'x',
			afterStatus: '] ',
			title: 't',
			end: '',
			marks: ' ✔ 2026-10-20 09:00',
			tail: ' 📅 2026-10-30 ^id',
		});
	});
	test('reads a ✔ mark only at the end of the title, after a space', () => {
		expect(parseItemLine('- [x] ✔ 2026-10-20')?.title).toBe('✔ 2026-10-20');
		expect(parseItemLine('- [x] a✔ 2026-10-20')?.title).toBe('a✔ 2026-10-20');
		expect(parseItemLine('- [x] a\t✔ 2026-10-20')?.title).toBe('a\t✔ 2026-10-20');
		expect(parseItemLine('- [x] a ✔ 2026-10-20 x')?.title).toBe('a ✔ 2026-10-20 x');
	});
	// CommonMark doesn't end a line at U+2028 or U+2029, so the line is still one item.
	test('reads a title holding a Unicode line separator', () => {
		expect(parseItemLine('- [ ] a\u2028b 📅 2026-10-30')?.title).toBe('a\u2028b');
	});
	test.each(['- bullet', '## h', '-[ ] x', '- [ab] x'])('returns null for %s', (t) => {
		expect(parseItemLine(t)).toBeNull();
	});
	test('round-trips through joinItemLine', () => {
		for (const t of [
			'- [ ] cutting board',
			'- [ ] storage boxes ⏳ 2026-10-21 📅 2026-10-30 #shop ^abc123',
			'* [ ] a 🔼',
			'- [ ] a ✔ 2026-10-19 10:00',
			`- [x] a ${STAMP} ✅ 2026-10-20 📅 2026-10-30`,
			'- [X] a',
			`- [ ] a ✔${VS16} 2026-10-20 10:00`,
			'- [ ] a ✔ 2026-10-20 09:07 ✔ 2026-10-20 09:00',
			'- [ ] a🔼 ',
			'  - [ ] indented  #t  ^id',
			'- [ ] a ✔ 2026-10-19 10:00 📅 2026-10-30',
			'- [x] a ✔ 2026-10-20 09:07 ✔ 2026-10-20 09:00',
			'- [ ] a 🔁 every week 📅 2026-10-30',
			'- [ ] a 📅 2026-10-30 ^id ',
		]) {
			expect(joinItemLine(parseItemLine(t) as NonNullable<ReturnType<typeof parseItemLine>>)).toBe(t);
		}
	});
	test('setTitle with the same title is a no-op when there are no doubled or leftover marks', () => {
		for (const t of [
			'- [ ] cutting board',
			'- [ ] storage boxes ⏳ 2026-10-21 📅 2026-10-30 #shop ^abc123',
			`- [x] a ${STAMP} ✅ 2026-10-20 📅 2026-10-30`,
			'* [ ] a 🔼',
		]) {
			expect(setTitle(t, (parseItemLine(t) as { title: string }).title)).toBe(t);
		}
	});
	test('does not treat a field-like word inside the title as a field', () => {
		expect(parseItemLine('- [ ] 📅 plan the trip')?.tail).toBe('');
	});
});

describe('markTime', () => {
	test.each([
		['✔ 2026-10-20 09:07', new Date(2026, 9, 20, 9, 7)],
		[`✔${VS16} 2026-10-20 09:07`, new Date(2026, 9, 20, 9, 7)],
		['✔ 2026-10-20', new Date(2026, 9, 20, 23, 59, 59, 999)],
		['✅ 2026-10-20', new Date(2026, 9, 20, 23, 59, 59, 999)],
		['✅2026-10-20', new Date(2026, 9, 20, 23, 59, 59, 999)],
	])('%s', (mark, expected) => {
		expect(markTime(mark)?.getTime()).toBe(expected.getTime());
	});
	test.each([
		['✔ 0099-10-20 09:07', 99],
		['✔ 0001-10-20', 1],
	])('%s keeps its year', (mark, year) => {
		expect(markTime(mark)?.getFullYear()).toBe(year);
	});
	test.each(['✔ 2026-13-01', '✔ 2026-02-30', '✔ 2026-10-20 25:99', '✔ 2026-10-20 24:00', '✅ 2026-00-10', 'nope'])(
		'null for %s',
		(mark) => {
			expect(markTime(mark)).toBeNull();
		},
	);
});

describe('markTime in a time zone that skips an hour', () => {
	// Node reads TZ again when it changes, so these dates are in Stockholm, which skipped from 02:00
	// to 03:00 on 2026-03-29.
	const zone = process.env.TZ;
	beforeAll(() => {
		process.env.TZ = 'Europe/Stockholm';
	});
	afterAll(() => {
		// Assigning undefined would store the string "undefined".
		if (zone === undefined) delete process.env.TZ;
		else process.env.TZ = zone;
	});
	test('a time in the skipped hour reads as the moment the clock shows then', () => {
		expect(markTime('✔ 2026-03-29 02:30')?.getTime()).toBe(new Date(2026, 2, 29, 3, 30).getTime());
	});
});

test('a long ⛔ line parses without catastrophic backtracking', () => {
	const line = `- [ ] a ⛔ a${' ,a'.repeat(26)}!`;
	const start = performance.now();
	parseItemLine(line);
	expect(performance.now() - start).toBeLessThan(50);
});

test('isDoneStatus is true for anything but a space', () => {
	expect(isDoneStatus(' ')).toBe(false);
	expect(isDoneStatus('x')).toBe(true);
	expect(isDoneStatus('X')).toBe(true);
	expect(isDoneStatus('-')).toBe(true);
});

test('formatStamp is local time on a 24-hour clock, zero-padded', () => {
	expect(formatStamp(now)).toBe(STAMP);
	expect(formatStamp(new Date(2026, 0, 5, 7, 3))).toBe('✔ 2026-01-05 07:03');
});

test('TASKS_SIGNIFIERS is the design’s 18', () => {
	expect([...TASKS_SIGNIFIERS].sort()).toEqual([...'🔺⏫🔼🔽⏬🛫➕⏳⌛📅📆🗓✅❌🔁🏁🆔⛔'.match(/./gu) as string[]].sort());
	expect(TASKS_SIGNIFIERS).toHaveLength(18);
});

describe('tailFields', () => {
	const slices = (fields: string) => tailFields(fields).map(({ from, to }) => fields.slice(from, to));

	test('gives each field left to right, without the whitespace between them', () => {
		expect(slices('⏳ 2026-11-08 #frozen 🔼')).toEqual(['⏳ 2026-11-08', '#frozen', '🔼']);
	});

	test('splits a tag glued to a field that follows it', () => {
		expect(slices('#frozen⏳ 2026-11-08')).toEqual(['#frozen', '⏳ 2026-11-08']);
	});
});

describe('the end in parseItemLine', () => {
	const full = '- [x] Physio ⭐ 🔚 5x ✔ 2026-11-14 18:05 🔁 every day ⏳ 2026-11-14 ^id';

	test('is its own part between the title and the marks, and the title is still starred', () => {
		const parts = parseItemLine(full);

		expect(parts).toMatchObject({
			title: 'Physio ⭐',
			end: ' 🔚 5x',
			marks: ' ✔ 2026-11-14 18:05',
			tail: ' 🔁 every day ⏳ 2026-11-14 ^id',
		});
		expect(isStarred(full)).toBe(true);
	});

	test('stays in the title of a line that does not repeat', () => {
		expect(parseItemLine('- [ ] Countdown 🔚 5x')).toMatchObject({ title: 'Countdown 🔚 5x', end: '' });
	});

	test('is kept by setTitle, tickLine and untickLine', () => {
		const open = '- [ ] Physio 🔚 5x 🔁 every day ⏳ 2026-11-14';

		expect(setTitle(open, 'Run')).toBe('- [ ] Run 🔚 5x 🔁 every day ⏳ 2026-11-14');
		expect(tickLine(open, new Date(2026, 10, 13, 9, 0))).toBe('- [x] Physio 🔚 5x ✔ 2026-11-13 09:00 🔁 every day ⏳ 2026-11-14');
		expect(untickLine(tickLine(open, new Date(2026, 10, 13, 9, 0)))).toBe(open);
	});

	test('does not count a 🔚 with no space before it', () => {
		expect(parseItemLine('- [ ] Physio🔚 5x 🔁 every day')).toMatchObject({ title: 'Physio🔚 5x', end: '' });
	});

	// Assumes a linear scan finishes in milliseconds and a quadratic one takes over several seconds here.
	test('reads a line with a long run of spaces before the 🔚 in well under a second', () => {
		const line = `- [ ] a${' '.repeat(100_000)}🔚 x y 🔁 every day`;
		const started = performance.now();

		const parts = parseItemLine(line);

		expect(performance.now() - started).toBeLessThan(1000);
		expect(parts?.end).toBe('');
	});

	// Assumes a linear scan finishes in milliseconds and a quadratic one takes seconds at this size.
	test('reads a line with a long run of 🔚 marks in well under a second', () => {
		const line = `- [ ] a ${'🔚'.repeat(60_000)} x y 🔁 every day`;
		const started = performance.now();

		const parts = parseItemLine(line);

		expect(performance.now() - started).toBeLessThan(1000);
		expect(parts?.end).toBe('');
	});
});
