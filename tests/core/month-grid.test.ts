import { afterEach, expect, test, vi } from 'vitest';
import { firstWeekday, monthOf, monthWeeks, moveDay, stepMonth, timeChoices } from '../../src/core/month-grid';

afterEach(() => vi.unstubAllGlobals());

test('firstWeekday reads the region', () => {
	expect(firstWeekday('sv-SE')).toBe(1);
	expect(firstWeekday('en-US')).toBe(7);
	expect(firstWeekday('ar-EG')).toBe(6);
});
test('firstWeekday is Monday without a region or a valid tag', () => {
	expect(firstWeekday('en')).toBe(1);
	expect(firstWeekday('')).toBe(1);
});
// `firstWeekday` reads only `Intl.Locale`, so the stand-ins hold nothing else.
test('firstWeekday reads the older weekInfo, and is Monday with neither', () => {
	vi.stubGlobal('Intl', { Locale: class { region = 'US'; weekInfo = { firstDay: 7 }; } });
	expect(firstWeekday('en-US')).toBe(7);
	vi.stubGlobal('Intl', { Locale: class { region = 'US'; } });
	expect(firstWeekday('en-US')).toBe(1);
});
test('monthWeeks starts each row on the first weekday', () => {
	const december = monthWeeks({ year: 2026, monthIndex: 11 }, 1);
	expect(december).toHaveLength(5);
	expect(december[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
	expect(december[4]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
	expect(monthWeeks({ year: 2027, monthIndex: 1 }, 1)).toHaveLength(4);
	expect(monthWeeks({ year: 2027, monthIndex: 1 }, 7)).toHaveLength(5);
	expect(monthWeeks({ year: 1, monthIndex: 0 }, 1)[0]?.[0]).toBe('0001-01-01');
});
test('moveDay moves by a day, a week and to the week\'s ends', () => {
	expect(moveDay('2026-12-01', 'ArrowRight', 1)).toBe('2026-12-02');
	expect(moveDay('2026-12-01', 'ArrowLeft', 1)).toBe('2026-11-30');
	expect(moveDay('2026-12-01', 'ArrowDown', 1)).toBe('2026-12-08');
	expect(moveDay('2026-12-01', 'ArrowUp', 1)).toBe('2026-11-24');
	expect(moveDay('2026-12-03', 'Home', 1)).toBe('2026-11-30');
	expect(moveDay('2026-12-03', 'End', 1)).toBe('2026-12-06');
	expect(moveDay('2026-12-03', 'Home', 7)).toBe('2026-11-29');
	expect(moveDay('2026-12-03', 'End', 7)).toBe('2026-12-05');
});
test('moveDay by a month or a year lands on the last day of a shorter month', () => {
	expect(moveDay('2027-01-31', 'PageDown', 1)).toBe('2027-02-28');
	expect(moveDay('2026-03-31', 'PageUp', 1)).toBe('2026-02-28');
	expect(moveDay('2028-02-29', 'Shift+PageUp', 1)).toBe('2027-02-28');
	expect(moveDay('2026-12-01', 'Shift+PageDown', 1)).toBe('2027-12-01');
});
test('moveDay stays inside 0001 to 9999', () => {
	expect(moveDay('0001-01-01', 'ArrowLeft', 1)).toBe('0001-01-01');
	expect(moveDay('9999-12-31', 'ArrowRight', 1)).toBe('9999-12-31');
	expect(moveDay('9999-12-15', 'PageDown', 1)).toBe('9999-12-15');
	expect(moveDay('9999-12-28', 'ArrowDown', 1)).toBe('9999-12-28');
	expect(moveDay('0001-06-01', 'Shift+PageUp', 1)).toBe('0001-06-01');
	expect(moveDay('9999-06-01', 'Shift+PageDown', 1)).toBe('9999-06-01');
});
test('monthOf gives the month a day is in, years before 100 included', () => {
	expect(monthOf('2026-12-31')).toEqual({ year: 2026, monthIndex: 11 });
	expect(monthOf('0001-01-01')).toEqual({ year: 1, monthIndex: 0 });
});
test('stepMonth stops at the format\'s years', () => {
	expect(stepMonth({ year: 2026, monthIndex: 11 }, 1)).toEqual({ year: 2027, monthIndex: 0 });
	expect(stepMonth({ year: 1, monthIndex: 0 }, -1)).toBeNull();
	expect(stepMonth({ year: 9999, monthIndex: 11 }, 1)).toBeNull();
});
test('timeChoices lists every 15 minutes, with an off-step time in its place', () => {
	const steps = timeChoices(null);
	expect(steps).toHaveLength(96);
	expect([steps[0], steps[95]]).toEqual(['00:00', '23:45']);
	expect(timeChoices('18:15')).toEqual(steps);
	const off = timeChoices('18:05');
	expect(off).toHaveLength(97);
	expect(off.slice(72, 75)).toEqual(['18:00', '18:05', '18:15']);
});
