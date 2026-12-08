import { describe, expect, test } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import { followLine } from '../../src/core/follow';
import { commonTime, commonWhen, countPhrase, groupState, headingChoices, planGroupDelete, planGroupLineEdit, planGroupRemoveDate, planGroupTick } from '../../src/core/group-edits';
import { EditHistory } from '../../src/core/history';
import { tickLine } from '../../src/core/item-line';
import { splitLines } from '../../src/core/lines';
import { planHeadingDelete, planItemDelete } from '../../src/core/list-actions';
import { RowSelection } from '../../src/core/selection';
import { setStar } from '../../src/core/star';
import { contentStartOf, crlf } from './edit-helpers';

const FRONT = '---\nprincelists: true\n---\n';
const TEXT = FRONT + '- [ ] a\n## B\n- [ ] b\n## C\n- [ ] c\n';
const body = (t: string | undefined) => t?.slice(FRONT.length);
const NOW = new Date(2026, 10, 7, 12, 0);

const linesOf = (text: string) => splitLines(text).map((line) => line.text);

describe('planGroupTick', () => {
	test('ticks only the unticked items', () => {
		const text = TEXT;
		const plan = planGroupTick(text, 3, [3, 4, 7], true, NOW);
		const expected = linesOf(text);
		expected[3] = tickLine('- [ ] a', NOW);
		expected[7] = tickLine('- [ ] c', NOW);
		expect(linesOf(plan?.next ?? '')).toEqual(expected);
		expect(plan).toMatchObject({ changed: 2, skipped: 0, edit: { start: 3, delta: 0, kind: 'change' } });
	});

	test('ticks repeating items like any other, keeping their checklists', () => {
		const text = TEXT.replace('- [ ] a', '- [ ] a 🔁 every day ⏳ 2026-11-07\n\t- [x] step').replace('- [ ] c', '- [ ] c 🔁 every week');
		const plan = planGroupTick(text, 3, [3, 8], true, NOW);
		const expected = linesOf(text);
		expected[3] = tickLine('- [ ] a 🔁 every day ⏳ 2026-11-07', NOW);
		expected[8] = tickLine('- [ ] c 🔁 every week', NOW);
		expect(linesOf(plan?.next ?? '')).toEqual(expected);
		expect(plan).toMatchObject({ changed: 2, skipped: 0, edit: { start: 3, delta: 0, kind: 'change' } });
	});

	test("skips a line that can't repeat among repeating items and counts it", () => {
		const text = TEXT.replace('- [ ] a', '- [ ] a 🔁 every day').replace('- [ ] b', '- [ ] b 🔁 every weekday').replace('- [ ] c', '- [ ] c 🔁 every week');
		const plan = planGroupTick(text, 3, [3, 5, 7], true, NOW);
		const expected = linesOf(text);
		expected[3] = tickLine('- [ ] a 🔁 every day', NOW);
		expected[7] = tickLine('- [ ] c 🔁 every week', NOW);
		expect(linesOf(plan?.next ?? '')).toEqual(expected);
		expect(plan).toMatchObject({ changed: 2, skipped: 1 });
	});

	test("throws the first skipped line's error when every item it would change was skipped", () => {
		const text = TEXT.replace('- [ ] a', '- [ ] a 🔚 soon 🔁 every day').replace('- [ ] c', '- [ ] c 🔁 every weekday');
		expect(() => planGroupTick(text, 3, [3, 7], true, NOW)).toThrow(expect.objectContaining({ problem: 'end' }));
	});

	test('returns null when nothing changes', () => {
		expect(planGroupTick(TEXT, 3, [3, 7], false, NOW)).toBeNull();
	});
});

describe('planGroupLineEdit', () => {
	test("edits each item's line and no other", () => {
		const plan = planGroupLineEdit(TEXT, 3, [3, 4, 5], (line) => setStar(line, true));
		const expected = linesOf(TEXT);
		expected[3] = setStar('- [ ] a', true);
		expected[5] = setStar('- [ ] b', true);
		expect(linesOf(plan?.next ?? '')).toEqual(expected);
		expect(plan).toMatchObject({ changed: 2, edit: { kind: 'change', start: 3, delta: 0 } });
	});
});

describe('groupState', () => {
	test('counts what the selection holds', () => {
		expect(groupState(TEXT, 3, [3, 4, 7])).toEqual({
			items: 2,
			headings: 1,
			anyUnticked: true,
			anyTicked: false,
			anyUnstarred: true,
			anyStarred: false,
			anyDated: false,
			anyTimed: false,
		});
	});
});

describe('group state and untick', () => {
	const mixed = FRONT + '- [x] a ⭐\n- [ ] b ⏳ 2026-11-08\n';

	test('reports ticked, starred and dated items', () => {
		expect(groupState(mixed, 3, [3, 4])).toEqual({
			items: 2,
			headings: 0,
			anyUnticked: true,
			anyTicked: true,
			anyUnstarred: true,
			anyStarred: true,
			anyDated: true,
			anyTimed: false,
		});
	});

	test('reports an item whose line has a reminder the plugin reads', () => {
		const timed = FRONT + '- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04\n- [ ] b ⏳ 2026-12-04\n';
		expect(groupState(timed, 3, [3]).anyTimed).toBe(true);
		expect(groupState(timed, 3, [4]).anyTimed).toBe(false);
	});

	test('unticks the ticked items only', () => {
		expect(body(planGroupTick(mixed, 3, [3, 4], false, NOW)?.next)).toBe('- [ ] a ⭐\n- [ ] b ⏳ 2026-11-08\n');
	});
});

describe('planGroupDelete', () => {
	test("deletes items and headings, keeping a lone heading's items", () => {
		expect(body(planGroupDelete(TEXT, 3, [3, 6])?.next)).toBe('## B\n- [ ] b\n- [ ] c\n');
	});

	test('deletes a heading with its selected items', () => {
		expect(body(planGroupDelete(TEXT, 3, [6, 7])?.next)).toBe('- [ ] a\n## B\n- [ ] b\n');
	});

	test.each([
		['as is', (t: string) => t],
		['with CRLF', crlf],
		['without the final newline', (t: string) => t.replace(/\n$/, '')],
	])('a group delete undoes byte for byte, %s', (_, shape) => {
		for (const rows of [[3, 6], [6, 7]]) {
			const text = shape(TEXT);
			const plan = planGroupDelete(text, 3, rows);
			if (!plan) throw new Error('expected a delete');
			const history = new EditHistory();
			history.wrote(text, plan.next, plan.edit);
			expect(history.undo(plan.next)?.next).toBe(text);
		}
	});

	test('the undo takes the lines back where they were', () => {
		const plan = planGroupDelete(TEXT, 3, [3, 6]);
		if (!plan) throw new Error('expected a delete');
		const history = new EditHistory();
		history.wrote(TEXT, plan.next, plan.edit);
		const undo = history.undo(plan.next);
		if (!undo) throw new Error('expected an undo');
		expect(followLine(4, undo.edit)).toBe(5);
		expect(followLine(5, undo.edit)).toBe(7);
	});

	test('the undo maps lines back past an item with notes', () => {
		const text = FRONT + '- [ ] x\n- [ ] a\n  n1\n  n2\n- [ ] b\n';
		for (const rows of [[4], [4, 7]]) {
			const plan = planGroupDelete(text, 3, rows);
			if (!plan) throw new Error('expected a delete');
			const history = new EditHistory();
			history.wrote(text, plan.next, plan.edit);
			const undo = history.undo(plan.next);
			if (!undo) throw new Error('expected an undo');
			expect(followLine(3, undo.edit)).toBe(3);
		}
	});

	test('deleting one row is the single delete', () => {
		expect(planGroupDelete(TEXT, 3, [3])?.next).toBe(planItemDelete(TEXT, 3, 3)?.next);
		expect(planGroupDelete(TEXT, 3, [6])?.next).toBe(planHeadingDelete(TEXT, 3, 6)?.next);
	});

	test('returns null for a row that is gone', () => {
		expect(planGroupDelete(TEXT, 3, [3, 99])).toBeNull();
	});

	test('maps each line through a delete', () => {
		const editing = new ListEditing((t) => contentStartOf(splitLines(t)));
		editing.text = TEXT;
		const selection = new RowSelection(editing);
		selection.toggle(5);
		selection.toggle(7);
		const plan = planGroupDelete(TEXT, 3, [3, 6]);
		if (!plan) throw new Error('expected a delete');
		editing.applyOwn(plan.next, plan.edit);
		expect(selection.lines()).toEqual([4, 5]);
	});
});

describe('headingChoices', () => {
	test('lists the headings to move to', () => {
		expect(headingChoices(TEXT, 3)).toEqual([
			{ label: 'Top of the list', headingLine: null },
			{ label: 'B', headingLine: 4 },
			{ label: 'C', headingLine: 6 },
		]);
		const same = FRONT + '## F\n## G\n## F\n';
		expect(headingChoices(same, 3).map((choice) => choice.label)).toEqual(['Top of the list', 'F, 1 of 2', 'G', 'F, 2 of 2']);
	});
});

describe('countPhrase', () => {
	test('names a count of items and headings', () => {
		expect(countPhrase(5, 0)).toBe('5 items');
		expect(countPhrase(4, 1)).toBe('4 items and 1 heading');
		expect(countPhrase(1, 0)).toBe('1 item');
		expect(countPhrase(0, 2)).toBe('2 headings');
	});
});

describe('commonWhen', () => {
	test('is the selected items\' shared When, headings left out', () => {
		const text = '# Week\n- [ ] a ⏳ 2026-12-04\n- [ ] b ⏳ 2026-12-04\n- [ ] c ⏳ 2026-12-05\n- [ ] d\n';
		expect(commonWhen(text, 0, [0, 1, 2])).toBe('2026-12-04');
		expect(commonWhen(text, 0, [1, 3])).toBeNull();
		expect(commonWhen(text, 0, [1, 4])).toBeNull();
		expect(commonWhen(text, 0, [0])).toBeNull();
	});
});

describe('commonTime', () => {
	const text =
		'- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 18:00\n- [ ] b ⏳ 2026-12-05 ⏰ 2026-12-05 18:00\n- [ ] c ⏳ 2026-12-04\n- [ ] d\n- [ ] e ⏳ 2026-12-04 ⏰ 2026-12-04\n';

	test('is the time every dated item has, an undated item left out', () => {
		expect(commonTime(text, 0, [0, 1, 3], '09:00')).toEqual({ kind: 'same', time: '18:00' });
	});

	test('is none while no dated item has a time', () => {
		expect(commonTime(text, 0, [2, 3], '09:00')).toEqual({ kind: 'none' });
	});

	test('is mixed when one dated item has a time and another none', () => {
		expect(commonTime(text, 0, [0, 2], '09:00')).toEqual({ kind: 'mixed' });
	});

	test('counts a date-only time at the default time', () => {
		expect(commonTime(text, 0, [0, 4], '18:00')).toEqual({ kind: 'same', time: '18:00' });
		expect(commonTime(text, 0, [0, 4], '09:00')).toEqual({ kind: 'mixed' });
	});

	test('leaves headings out', () => {
		expect(commonTime('# Week\n' + text, 0, [0, 1], '09:00')).toEqual({ kind: 'same', time: '18:00' });
	});
});

describe('planGroupRemoveDate', () => {
	test('counts repeats removed alongside their last date and leaves repeats with another date (#664)', () => {
		const text =
			FRONT +
			'- [ ] a 🔁 every week ⏳ 2026-12-01\n' +
			'- [ ] b ⏳ 2026-12-02\n' +
			'- [ ] c 🔁 every day 📅 2026-12-03 ⏳ 2026-12-02\n';
		const plan = planGroupRemoveDate(text, contentStartOf(splitLines(text)), [3, 4, 5]);
		expect(plan?.changed).toBe(3);
		expect(plan?.repeatsRemoved).toBe(1);
		expect(body(plan?.next)).toBe('- [ ] a\n- [ ] b\n- [ ] c 🔁 every day 📅 2026-12-03\n');
	});

	test('returns null when no selected item has a scheduled date (#664)', () => {
		const text = FRONT + '- [ ] a\n- [ ] b 🔁 every day 📅 2026-12-03\n';
		expect(planGroupRemoveDate(text, contentStartOf(splitLines(text)), [3, 4])).toBeNull();
	});
});
