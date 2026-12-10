import { describe, expect, it } from 'vitest';
import { listInheritedTags, type RowFilter } from '../../src/core/display';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import { datedItems } from '../../src/core/schedule';
import { formatSharedItem, formatSharedList, formatSharedSchedule, formatSharedSection, formatSharedSelection } from '../../src/core/share';
import { NO_LIT_TAGS } from '../../src/core/tags';

const NOW = new Date('2026-12-10T12:00:00');
const DAY_MS = 24 * 60 * 60 * 1000;

function baseFilter(overrides: Partial<RowFilter> = {}): RowFilter {
	return {
		showArchived: false,
		starredOnly: false,
		archiveDelayMs: DAY_MS,
		find: null,
		lit: NO_LIT_TAGS,
		keepLine: null,
		collapsed: new Set(),
		...overrides,
	};
}

function parseDoc(text: string, contentStart = 0, listTags: readonly string[] = []) {
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const inherited = listInheritedTags(lines, model, listTags);
	return { lines, model, inherited };
}

describe('formatSharedItem', () => {
	it('keeps stars, dates, reminders, repeats and tags while stripping done stamps, Tasks IDs and block IDs', () => {
		const text = '- [x] Buy milk ⭐ ✔ 2026-12-10 10:00 ⏳ 2026-12-10 📅 2026-12-12 ⏰ 2026-12-10 09:00 🔁 every week 🆔 abc ⛔ def #errands ✅ 2026-12-10 ^item-1';
		const { lines, model } = parseDoc(text);
		expect(formatSharedItem(lines, model, 0)).toBe('- [x] Buy milk ⭐ ⏳ 2026-12-10 📅 2026-12-12 ⏰ 2026-12-10 09:00 🔁 every week #errands');
	});

	it('includes indented notes and trims trailing blank lines', () => {
		const text = [
			'- [ ] Fresh basil ⏳ 2026-12-10 #curry',
			'\tOrganic if available',
			'',
			'\t- check the herb section',
			'',
		].join('\n');
		const { lines, model } = parseDoc(text);
		expect(formatSharedItem(lines, model, 0)).toBe([
			'- [ ] Fresh basil ⏳ 2026-12-10 #curry',
			'  Organic if available',
			'',
			'  - check the herb section',
		].join('\n'));
	});

	it('returns null for an empty item or a non-item line', () => {
		const { lines, model } = parseDoc('## Heading\n- [ ] \n- [ ] 🆔 abc ^id-1');
		expect(formatSharedItem(lines, model, 0)).toBeNull();
		expect(formatSharedItem(lines, model, 1)).toBeNull();
		expect(formatSharedItem(lines, model, 2)).toBeNull();
	});
});

describe('formatSharedList', () => {
	const listText = [
		'---',
		'princelists: true',
		'---',
		'- [ ] Call dentist ⭐ ⏳ 2026-12-10',
		'',
		'## Produce',
		'- [ ] Lemons #curry',
		'\tTwo bags',
		'- [x] Old apples ✔ 2026-12-01 09:00',
		'- [x] Recent pears ✔ 2026-12-10 11:00',
		'',
		'## Bakery',
		'Check sourdough timing.',
		'- [ ] Sourdough bread',
	].join('\n');

	it('formats visible sections with list title and skips archived items by default', () => {
		const { lines, model, inherited } = parseDoc(listText, 3);
		const shared = formatSharedList(lines, model, NOW, baseFilter(), inherited, 'Groceries');
		expect(shared).toBe([
			'Groceries',
			'',
			'- [ ] Call dentist ⭐ ⏳ 2026-12-10',
			'',
			'Produce',
			'- [ ] Lemons #curry',
			'  Two bags',
			'- [x] Recent pears',
			'',
			'Bakery',
			'Check sourdough timing.',
			'',
			'- [ ] Sourdough bread',
		].join('\n'));
	});

	it('includes archived items when showArchived is true', () => {
		const { lines, model, inherited } = parseDoc(listText, 3);
		const shared = formatSharedList(lines, model, NOW, baseFilter({ showArchived: true }), inherited, 'Groceries');
		expect(shared).toContain('- [x] Old apples');
	});

	it('respects active filters and omits empty sections', () => {
		const { lines, model, inherited } = parseDoc(listText, 3);
		const shared = formatSharedList(lines, model, NOW, baseFilter({ starredOnly: true }), inherited, 'Groceries');
		expect(shared).toBe('Groceries\n\n- [ ] Call dentist ⭐ ⏳ 2026-12-10');
	});

	it('ignores collapsed headings so collapsing for scrolling does not drop items', () => {
		const { lines, model, inherited } = parseDoc(listText, 3);
		const shared = formatSharedList(lines, model, NOW, baseFilter({ collapsed: new Set([5, 11]) }), inherited, 'Groceries');
		expect(shared).toContain('Produce\n- [ ] Lemons #curry');
		expect(shared).toContain('Bakery\nCheck sourdough timing.');
	});

	it('returns null when nothing is visible', () => {
		const { lines, model, inherited } = parseDoc('---\nprincelists: true\n---\n## Empty', 3);
		expect(formatSharedList(lines, model, NOW, baseFilter(), inherited, 'Empty')).toBeNull();
	});
});

describe('formatSharedSection', () => {
	it('formats one section even when collapsed and respects filters', () => {
		const text = [
			'## Produce',
			'- [ ] Lemons ⭐',
			'- [ ] Onions',
			'## Bakery',
			'- [ ] Bread',
		].join('\n');
		const { lines, model, inherited } = parseDoc(text);
		expect(formatSharedSection(lines, model, NOW, baseFilter({ collapsed: new Set([0]) }), inherited, 0)).toBe([
			'Produce',
			'- [ ] Lemons ⭐',
			'- [ ] Onions',
		].join('\n'));
		expect(formatSharedSection(lines, model, NOW, baseFilter({ starredOnly: true }), inherited, 0)).toBe([
			'Produce',
			'- [ ] Lemons ⭐',
		].join('\n'));
		expect(formatSharedSection(lines, model, NOW, baseFilter({ starredOnly: true }), inherited, 3)).toBeNull();
	});
});

describe('formatSharedSelection', () => {
	it('formats selected items and headings in file order with blank lines before mid-selection headings', () => {
		const text = [
			'## Produce',
			'- [ ] Lemons #curry',
			'\tOrganic',
			'- [x] Basil ✔ 2026-12-10 10:00',
			'## Bakery',
			'- [ ] Bread',
		].join('\n');
		const { lines, model } = parseDoc(text);
		expect(formatSharedSelection(lines, model, [5, 0, 1, 4])).toBe([
			'Produce',
			'- [ ] Lemons #curry',
			'  Organic',
			'',
			'Bakery',
			'- [ ] Bread',
		].join('\n'));
	});

	it('returns null when nothing shareable is selected', () => {
		const { lines, model } = parseDoc('- [ ] Milk');
		expect(formatSharedSelection(lines, model, [])).toBeNull();
		expect(formatSharedSelection(lines, model, [99])).toBeNull();
	});
});

describe('formatSharedSchedule', () => {
	const groceries = datedItems('- [ ] Buy lemons ⏳ 2026-12-10\n\tTwo bags\n- [ ] Pay rent ⏳ 2026-12-08', 0, { path: 'Groceries.md', name: 'Groceries' });
	const work = datedItems('- [ ] Send report ⏳ 2026-12-10\n- [ ] Plan sprint ⏳ 2026-12-12', 0, { path: 'Work.md', name: 'Work' });

	it('formats grouped-by-list schedule groups', () => {
		const shared = formatSharedSchedule({
			mode: 'groups',
			groups: [
				{ name: 'Overdue', items: [groceries[1]!] },
				{ name: 'Today', items: [groceries[0]!, work[0]!] },
				{ name: 'Upcoming', items: [work[1]!] },
			],
			byList: true,
		});
		expect(shared).toBe([
			'Schedule',
			'',
			'Overdue',
			'Groceries',
			'- [ ] Pay rent ⏳ 2026-12-08',
			'',
			'Today',
			'Groceries',
			'- [ ] Buy lemons ⏳ 2026-12-10',
			'  Two bags',
			'',
			'Work',
			'- [ ] Send report ⏳ 2026-12-10',
			'',
			'Upcoming',
			'Work',
			'- [ ] Plan sprint ⏳ 2026-12-12',
		].join('\n'));
	});

	it('formats a selected day sorted by date with list names', () => {
		const shared = formatSharedSchedule({
			mode: 'day',
			dayLabel: 'Thursday, December 10',
			items: [groceries[0]!, work[0]!],
			byList: false,
		});
		expect(shared).toBe([
			'Schedule — Thursday, December 10',
			'',
			'- [ ] Buy lemons ⏳ 2026-12-10 (Groceries)',
			'  Two bags',
			'- [ ] Send report ⏳ 2026-12-10 (Work)',
		].join('\n'));
	});

	it('keeps a date-only scheduled item when sorted by date', () => {
		const datedOnly = datedItems('- [ ] ⏳ 2026-12-10', 0, { path: 'Groceries.md', name: 'Groceries' });
		expect(formatSharedSchedule({ mode: 'day', dayLabel: 'Today', items: datedOnly, byList: false })).toBe(
			'Schedule — Today\n\n- [ ] ⏳ 2026-12-10 (Groceries)',
		);
	});

	it('returns null when no items are shown', () => {
		expect(formatSharedSchedule({ mode: 'groups', groups: [{ name: 'Today', items: [] }], byList: true })).toBeNull();
		expect(formatSharedSchedule({ mode: 'day', dayLabel: 'Today', items: [], byList: false })).toBeNull();
	});
});
