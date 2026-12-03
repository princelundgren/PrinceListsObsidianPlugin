import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { eventIdInput, extractCalendarItems } from '../../src/core/calendar-items';

const sha256 = async (input: string): Promise<string> =>
	createHash('sha256').update(input, 'utf8').digest('hex');

const baseParams = {
	filePath: 'Lists/Groceries.md',
	contentStart: 0,
	defaultHour: '09:00',
	calendarId: 'princelists-abc123',
	vaultName: 'My Vault',
	today: '2026-12-04',
	hash: sha256,
};

describe('eventIdInput', () => {
	test('joins calendarId, filePath, plainTitle, and occurrence with NUL', () => {
		expect(eventIdInput('princelists-abc', 'Lists/Home.md', 'Buy milk', 2))
			.toBe('princelists-abc\x00Lists/Home.md\x00Buy milk\x002');
	});
});

describe('extractCalendarItems', () => {
	test('extracts open items with explicit ⏰, date-only ⏰, and When', async () => {
		const text = [
			'- [ ] Call dentist ⏰ 2026-12-05 14:30 ⏳ 2026-12-05',
			'- [ ] Pick up parcel ⏰ 2026-12-06',
			'- [ ] Pay rent ⏳ 2026-12-07',
			'- [ ] No date at all',
			'- [ ] Invalid reminder ⏰ 2026-02-30 10:00 ⏳ 2026-12-08',
			'- [ ] Invalid reminder alone ⏰ 2026-02-30 10:00',
		].join('\n');

		const items = await extractCalendarItems({ ...baseParams, text });
		expect(items).toHaveLength(4);
		expect(items[0]).toMatchObject({
			summary: 'Call dentist',
			day: '2026-12-05',
			time: '14:30',
			atDefaultHour: false,
			description: 'obsidian://open?vault=My%20Vault&file=Lists%2FGroceries.md',
			pastDays: -1,
		});
		expect(items[0]?.id).toBe(`pl1-${await sha256(eventIdInput('princelists-abc123', 'Lists/Groceries.md', 'Call dentist', 0))}`);
		expect(items[1]).toMatchObject({
			summary: 'Pick up parcel',
			day: '2026-12-06',
			time: '09:00',
			atDefaultHour: true,
			pastDays: -2,
		});
		expect(items[2]).toMatchObject({
			summary: 'Pay rent',
			day: '2026-12-07',
			time: '09:00',
			atDefaultHour: true,
			pastDays: -3,
		});
		expect(items[3]).toMatchObject({
			summary: 'Invalid reminder',
			day: '2026-12-08',
			time: '09:00',
			atDefaultHour: true,
			pastDays: -4,
		});
	});

	test('keeps IDs star-invariant and strips the star from summary', async () => {
		const plain = await extractCalendarItems({
			...baseParams,
			text: '- [ ] Call mom ⏳ 2026-12-05',
		});
		const starred = await extractCalendarItems({
			...baseParams,
			text: '- [ ] Call mom ⭐ ⏳ 2026-12-05',
		});
		expect(starred[0]?.id).toBe(plain[0]?.id);
		expect(starred[0]?.summary).toBe('Call mom');
	});

	test('uses "Untitled item" when the title is empty', async () => {
		const items = await extractCalendarItems({
			...baseParams,
			text: '- [ ] ⏳ 2026-12-05',
		});
		expect(items[0]?.summary).toBe('Untitled item');
		expect(items[0]?.id).toBe(`pl1-${await sha256(eventIdInput('princelists-abc123', 'Lists/Groceries.md', '', 0))}`);
	});

	test('counts duplicate titles across ticked and archived items so ticking does not renumber siblings', async () => {
		const before = [
			'- [ ] Buy milk ⏳ 2026-12-05',
			'- [ ] Buy milk ⏳ 2026-12-06',
		].join('\n');
		const afterTick = [
			'- [x] Buy milk ✔ 2026-12-04 08:00 ⏳ 2026-12-05',
			'- [ ] Buy milk ⏳ 2026-12-06',
		].join('\n');

		const itemsBefore = await extractCalendarItems({ ...baseParams, text: before });
		const itemsAfter = await extractCalendarItems({ ...baseParams, text: afterTick });
		expect(itemsBefore).toHaveLength(2);
		expect(itemsAfter).toHaveLength(1);
		expect(itemsAfter[0]?.id).toBe(itemsBefore[1]?.id);
	});

	test('projects ticked repeating items via nextRepeatLine without writing the file', async () => {
		const text = [
			'- [x] Water plants ✔ 2026-12-04 08:10 ⏰ 2026-12-04 20:00 🔁 every day ⏳ 2026-12-04',
			'- [x] One-off ✔ 2026-12-04 08:10 ⏳ 2026-12-04',
			'- [x] Last repeat 🔚 1x ✔ 2026-12-04 08:10 🔁 every day ⏳ 2026-12-04',
		].join('\n');

		const items = await extractCalendarItems({ ...baseParams, text });
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			summary: 'Water plants',
			day: '2026-12-05',
			time: '20:00',
			atDefaultHour: false,
			pastDays: -1,
		});
	});

	test('respects contentStart to skip frontmatter and computes positive pastDays for past dates', async () => {
		const text = [
			'---',
			'princelists: true',
			'---',
			'- [ ] Yesterday ⏳ 2026-12-03',
			'- [ ] Three days ago ⏳ 2026-12-01',
		].join('\n');

		const items = await extractCalendarItems({ ...baseParams, text, contentStart: 3 });
		expect(items.map((item) => ({ summary: item.summary, pastDays: item.pastDays }))).toEqual([
			{ summary: 'Yesterday', pastDays: 1 },
			{ summary: 'Three days ago', pastDays: 3 },
		]);
	});

	test('reads a hand-written ⏰ after Tasks fields (edge case 28)', async () => {
		const text = '- [ ] Take meds ⏳ 2026-12-05 ⏰ 2026-12-05 08:15';
		const items = await extractCalendarItems({ ...baseParams, text });
		expect(items[0]).toMatchObject({
			summary: 'Take meds',
			day: '2026-12-05',
			time: '08:15',
			atDefaultHour: false,
		});
	});
});
