import { describe, expect, test } from 'vitest';
import { isFiltered, itemRow, tickRedraws, visibleSections, type ItemRow, type ListRow } from '../../src/core/display';
import { NO_INHERITED_TAGS } from '../../src/core/inherited-tags';
import { sortSectionRows, type ListSort } from '../../src/core/sort';
import { NO_LIT_TAGS } from '../../src/core/tags';
import { containing, list } from './edit-helpers';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 10, 12, 0);

const item = (
	titleLine: number,
	title: string,
	overrides: Partial<ItemRow> = {},
): ItemRow => ({
	kind: 'item',
	titleLine,
	title,
	label: overrides.label ?? title,
	done: false,
	archived: false,
	starred: false,
	when: null,
	tags: [],
	tailTags: [],
	repeats: false,
	reminder: null,
	...overrides,
});

const titlesOf = (rows: readonly ListRow[]): string[] =>
	rows.map((row) => (row.kind === 'item' ? row.title : `${row.kind}:${row.text}`));

describe('sortSectionRows', () => {
	test('returns rows in original order when sort is none', () => {
		const rows: ListRow[] = [item(0, 'Zebra'), item(1, 'Apple')];
		expect(titlesOf(sortSectionRows(rows, 'none', '09:00'))).toEqual(['Zebra', 'Apple']);
	});

	test('sorts by date: soonest first, same-day reminder time breaks ties, undated last, ties stable', () => {
		const rows: ListRow[] = [
			item(0, 'Undated A'),
			item(1, 'Later', { when: '2026-12-15' }),
			item(2, 'Today no reminder', { when: '2026-12-10' }),
			item(3, 'Today 14:00', { when: '2026-12-10', reminder: { day: '2026-12-10', time: '14:00' } }),
			item(4, 'Today date-only reminder', { when: '2026-12-10', reminder: { day: '2026-12-10', time: null } }),
			item(5, 'Today 08:30', { when: '2026-12-10', reminder: { day: '2026-12-10', time: '08:30' } }),
			item(6, 'Earlier', { when: '2026-12-09' }),
			item(7, 'Undated B'),
		];
		expect(titlesOf(sortSectionRows(rows, 'date', '09:00'))).toEqual([
			'Earlier',
			'Today 08:30',
			'Today date-only reminder',
			'Today 14:00',
			'Today no reminder',
			'Later',
			'Undated A',
			'Undated B',
		]);
	});

	test('ignores a reminder whose day differs from the item when day', () => {
		const rows: ListRow[] = [
			item(0, 'First', { when: '2026-12-10', reminder: { day: '2026-12-09', time: '08:00' } }),
			item(1, 'Second', { when: '2026-12-10', reminder: { day: '2026-12-10', time: '15:00' } }),
		];
		expect(titlesOf(sortSectionRows(rows, 'date', '09:00'))).toEqual(['Second', 'First']);
	});

	test('sorts starred first and preserves order within each group', () => {
		const rows: ListRow[] = [
			item(0, 'Plain 1'),
			item(1, 'Star 1', { starred: true }),
			item(2, 'Plain 2'),
			item(3, 'Star 2', { starred: true }),
		];
		expect(titlesOf(sortSectionRows(rows, 'starred', '09:00'))).toEqual([
			'Star 1',
			'Star 2',
			'Plain 1',
			'Plain 2',
		]);
	});

	test('sorts alphabetically case-insensitively by label and preserves ties', () => {
		const rows: ListRow[] = [
			item(0, 'banana'),
			item(1, 'Apple'),
			item(2, 'apricot'),
			item(3, 'apple'),
			item(4, '', { label: 'aardvark' }),
		];
		const sorted = sortSectionRows(rows, 'alpha', '09:00') as ItemRow[];
		expect(sorted.map((r) => r.titleLine)).toEqual([4, 1, 3, 2, 0]);
	});

	test('sorts unticked before ticked and preserves order within each group', () => {
		const rows: ListRow[] = [
			item(0, 'Done 1', { done: true }),
			item(1, 'Open 1'),
			item(2, 'Done 2', { done: true }),
			item(3, 'Open 2'),
		];
		expect(titlesOf(sortSectionRows(rows, 'unticked', '09:00'))).toEqual([
			'Open 1',
			'Open 2',
			'Done 1',
			'Done 2',
		]);
	});

	test('sorts each contiguous item run separately around text and untouched blocks', () => {
		const rows: ListRow[] = [
			item(0, 'Milk'),
			item(1, 'Apples'),
			{ kind: 'text', start: 2, text: 'Bakery', tags: [] },
			item(3, 'Sourdough'),
			item(4, 'Bagels'),
			{ kind: 'untouched', start: 5, text: '```txt\nnote\n```' },
			item(6, 'Tea'),
			item(7, 'Coffee'),
		];
		expect(titlesOf(sortSectionRows(rows, 'alpha', '09:00'))).toEqual([
			'Apples',
			'Milk',
			'text:Bakery',
			'Bagels',
			'Sourdough',
			'untouched:```txt\nnote\n```',
			'Coffee',
			'Tea',
		]);
	});

	test('sorts archived items together with non-archived items in the same run', () => {
		const rows: ListRow[] = [
			item(0, 'Beta'),
			item(1, 'Alpha archived', { done: true, archived: true }),
			item(2, 'Gamma'),
		];
		expect(titlesOf(sortSectionRows(rows, 'alpha', '09:00'))).toEqual([
			'Alpha archived',
			'Beta',
			'Gamma',
		]);
	});
});

describe('visibleSections with sort', () => {
	const sectionsOf = (text: string, sort: ListSort, opts: { showArchived?: boolean; query?: string; collapsed?: Set<number> } = {}) => {
		const { lines, model } = list(text);
		return visibleSections(
			lines,
			model,
			NOW,
			{
				showArchived: opts.showArchived ?? false,
				starredOnly: false,
				lit: NO_LIT_TAGS,
				archiveDelayMs: DAY,
				find: containing(opts.query ?? ''),
				keepLine: null,
				collapsed: opts.collapsed ?? new Set(),
				sort,
				defaultReminderTime: '09:00',
			},
			NO_INHERITED_TAGS,
		);
	};

	test('sorts within each section without treating sort as a filter', () => {
		const text = [
			'## First',
			'- [ ] Zebra',
			'- [ ] Apple',
			'## Collapsed',
			'- [ ] Delta',
			'- [ ] Beta',
		].join('\n');
		const filter = { find: null, starredOnly: false, lit: NO_LIT_TAGS };
		expect(isFiltered(filter)).toBe(false);

		const sections = sectionsOf(text, 'alpha', { collapsed: new Set([3]) });
		expect(sections[1]?.rows.map((r) => (r.kind === 'item' ? r.title : ''))).toEqual(['Apple', 'Zebra']);
		expect(sections[2]?.collapsed).toBe(true);
		expect(sections[2]?.rows).toEqual([]);
	});

	test('sorts archived items alongside active items when showArchived is on', () => {
		const text = [
			'## Tasks',
			'- [ ] Later ⏳ 2026-12-12',
			'- [x] Old archived ✔ 2026-12-01 10:00 ⏳ 2026-12-01',
			'- [ ] Today ⏳ 2026-12-10',
		].join('\n');
		const sections = sectionsOf(text, 'date', { showArchived: true });
		expect(sections[1]?.rows.map((r) => (r.kind === 'item' ? r.title : ''))).toEqual([
			'Old archived',
			'Today',
			'Later',
		]);
	});

	test('combines sort with search filter', () => {
		const text = [
			'## Groceries',
			'- [ ] Oat milk',
			'- [ ] Almond milk',
			'- [ ] Bread',
		].join('\n');
		const sections = sectionsOf(text, 'alpha', { query: 'milk' });
		expect(sections[1]?.rows.map((r) => (r.kind === 'item' ? r.title : ''))).toEqual([
			'Almond milk',
			'Oat milk',
		]);
	});
});

describe('tickRedraws with sort', () => {
	test('redraws on tick when sorted by unticked', () => {
		const was = itemRow('- [ ] Buy milk', 0, NOW, DAY);
		const ticked = itemRow('- [x] Buy milk ✔ 2026-12-10 12:00', 0, NOW, DAY);
		const colors = { overdueColor: 'red' as const, todayColor: 'none' as const, upcomingColor: 'none' as const };
		expect(tickRedraws(was, ticked, '2026-12-10', false, colors, 'none')).toBe(false);
		expect(tickRedraws(was, ticked, '2026-12-10', false, colors, 'unticked')).toBe(true);
	});
});
