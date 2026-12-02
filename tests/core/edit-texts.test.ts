import { describe, expect, test } from 'vitest';
import { UnsafeEditError } from '../../src/core/edit-check';
import { planTextDuplicate } from '../../src/core/duplicate';
import { followLine } from '../../src/core/follow';
import { splitLines } from '../../src/core/lines';
import { parseList, type Section } from '../../src/core/parse';
import { planTextDelete, planTextInsert, planTextMove, textEndOfSection, type TextPlace } from '../../src/core/text-actions';
import { contentStartOf, crlf } from './edit-helpers';

const start = (text: string) => contentStartOf(splitLines(text));
const insert = (text: string, place: TextPlace, paragraph = ['Sep']) => planTextInsert(text, start(text), place, paragraph);
const del = (text: string, at: number) => planTextDelete(text, start(text), at)?.next;
const move = (text: string, at: number, place: TextPlace) => planTextMove(text, start(text), at, place);

describe('planTextInsert', () => {
	test('writes the paragraph with an empty line above and below', () => {
		const plan = insert('- [ ] a\n- [ ] b\n', { afterItem: 0 });
		expect(plan?.next).toBe('- [ ] a\n\nSep\n\n- [ ] b\n');
		expect(plan?.line).toBe(2);
		expect(plan && followLine(0, plan.edit)).toBe(0);
		expect(plan && followLine(1, plan.edit)).toBe(4);
	});
	test('writes no empty line below at the end of a file, which keeps its ending', () => {
		expect(insert('- [ ] a\n- [ ] b', { afterItem: 1 })?.next).toBe('- [ ] a\n- [ ] b\n\nSep');
		expect(insert('- [ ] a\n- [ ] b\n', { afterItem: 1 })?.next).toBe('- [ ] a\n- [ ] b\n\nSep\n');
	});
	test('under a heading, directly under it, above its items', () => {
		expect(insert('## H\n- [ ] a\n', { underHeading: 0 })?.next).toBe('## H\n\nSep\n\n- [ ] a\n');
	});
	test('under a setext heading, below its underline', () => {
		expect(insert('H\n==\n- [ ] a\n', { underHeading: 0 })?.next).toBe('H\n==\n\nSep\n\n- [ ] a\n');
	});
	test('under a setext heading that opens with a link definition', () => {
		const text = '- [ ] z\n\nSep\n\n[a]: /x\nH\n==\n- [ ] a\n';
		expect(insert(text, { underHeading: 5 }, ['New'])?.next).toBe('- [ ] z\n\nSep\n\n[a]: /x\nH\n==\n\nNew\n\n- [ ] a\n');
	});
	test('after a text, past the empty line below it, which it shares', () => {
		expect(insert('- [ ] a\n\nOne\n\n- [ ] b\n', { afterText: 2 }, ['Two'])?.next).toBe('- [ ] a\n\nOne\n\nTwo\n\n- [ ] b\n');
	});
	test("in a CRLF file, every new line ends with the file's ending", () => {
		expect(insert(crlf('- [ ] a\n- [ ] b\n'), { afterItem: 0 }, ['One', 'two'])?.next).toBe(crlf('- [ ] a\n\nOne\ntwo\n\n- [ ] b\n'));
	});
	test('null when nothing is on the place any more', () => {
		expect(insert('- [ ] a\n', { afterItem: 3 })).toBeNull();
		expect(insert('- [ ] a\n', { afterText: 0 })).toBeNull();
		expect(insert('- [ ] a\n', { underHeading: 0 })).toBeNull();
	});
	test('writes lines typed as another block as they read, as a save in a text does', () => {
		expect(insert('- [ ] a\n', { afterItem: 0 }, ['# H'])?.next).toBe('- [ ] a\n\n# H\n');
		expect(insert('- [ ] a\n', { afterItem: 0 }, ['One', '', 'Two'])?.next).toBe('- [ ] a\n\nOne\n\nTwo\n');
	});
	test('refuses lines that would change how the blocks around them read', () => {
		expect(() => insert('- [ ] a\n', { afterItem: 0 }, ['    code'])).toThrow(UnsafeEditError);
	});
});

describe('planTextDelete', () => {
	test('refuses when the line below would become the item\'s notes', () => {
		expect(() => del('- [ ] a\n\nSep\n\n    code\n', 2)).toThrow(UnsafeEditError);
	});
	test('takes the text out with the empty lines around it, so tight items close up', () => {
		expect(del('- [ ] a\n\nSep\n\n- [ ] b\n', 2)).toBe('- [ ] a\n- [ ] b\n');
	});
	test('under a heading', () => {
		expect(del('## H\n\nIntro\n\n- [ ] a\n', 2)).toBe('## H\n- [ ] a\n');
	});
	test('the last text, and the file keeps its ending', () => {
		expect(del('- [ ] a\n\nSep', 2)).toBe('- [ ] a');
	});
	test('keeps an empty line where the rows on either side need one', () => {
		expect(del('- [ ] a\n\nSep\n\n| t |\n| - |\n', 2)).toBe('- [ ] a\n\n| t |\n| - |\n');
	});
	test('keeps one empty line beside another text, which has one above and below', () => {
		expect(del('- [ ] a\n\nOne\n\nTwo\n\n- [ ] b\n', 4)).toBe('- [ ] a\n\nOne\n\n- [ ] b\n');
		expect(del('## H\n\nOne\n\nTwo\n\n- [ ] a\n', 2)).toBe('## H\n\nTwo\n\n- [ ] a\n');
	});
	test('the lines it took out go nowhere, and the lines below move up', () => {
		const plan = planTextDelete('- [ ] a\n\nSep\n\n- [ ] b\n', 0, 2);
		expect(plan && [0, 2, 4].map((line) => followLine(line, plan.edit))).toEqual([0, null, 1]);
	});
	test('its undo writes the text back', () => {
		const text = '- [ ] a\n\nSep\n\n- [ ] b\n';
		const plan = planTextDelete(text, 0, 2);
		expect(plan?.undo).toMatchObject({ next: text, expected: plan?.next });
	});
	test('null when no text starts on the line', () => {
		expect(del('- [ ] a\n\nSep\n', 0)).toBeUndefined();
		expect(del('- [ ] a\n\nSep\n', 1)).toBeUndefined();
	});
});

describe('planTextMove', () => {
	const T = '- [ ] a\n- [ ] b\n\nSep\n\n- [ ] c\n- [ ] d\n';

	test('refuses when the line below where it was would become the item\'s notes', () => {
		expect(() => move('## H\n- [ ] a\n\nSep\n\n    code\n', 3, { underHeading: 0 })).toThrow(UnsafeEditError);
	});

	test('moves the text with its empty lines, and the items it left close up', () => {
		const plan = move(T, 3, { afterItem: 6 });
		expect(plan?.next).toBe('- [ ] a\n- [ ] b\n- [ ] c\n- [ ] d\n\nSep\n');
		expect(plan && followLine(3, plan.edit)).toBe(5);
		expect(plan && followLine(5, plan.edit)).toBe(2);
	});
	test('keeps an empty line where it was when the rows on either side need one', () => {
		const text = '- [ ] a\n\nOne\n\nTwo\n\n- [ ] b\n';
		const plan = move(text, 2, { afterItem: 6 });
		expect(plan?.next).toBe('- [ ] a\n\nTwo\n\n- [ ] b\n\nOne\n');
		expect(plan && followLine(4, plan.edit)).toBe(2);
		expect(plan && followLine(1, plan.edit)).toBeNull();
	});
	test('keeps one empty line where it was beside another text', () => {
		expect(move('- [ ] a\n\nOne\n\nTwo\n\n- [ ] b\n', 4, { afterItem: 0 })?.next).toBe('- [ ] a\n\nTwo\n\nOne\n\n- [ ] b\n');
	});
	test('up, under a heading', () => {
		expect(move('## H\n- [ ] a\n\nSep\n', 3, { underHeading: 0 })?.next).toBe('## H\n\nSep\n\n- [ ] a\n');
	});
	test('null when it would stay where it is, or the text or place is gone', () => {
		expect(move(T, 3, { afterItem: 1 })).toBeNull();
		expect(move(T, 3, { afterText: 3 })).toBeNull();
		expect(move(T, 2, { afterItem: 6 })).toBeNull();
		expect(move(T, 3, { afterItem: 2 })).toBeNull();
	});
	test('directly above a thematic break, with an empty line between, so the text never becomes a setext heading', () => {
		expect(move('- [ ] a\n\nSep\n\n- [ ] b\n---\n', 2, { afterItem: 4 })?.next).toBe('- [ ] a\n- [ ] b\n\nSep\n\n---\n');
	});
});

describe('textEndOfSection', () => {
	const endOf = (text: string, section = 0) => {
		const model = parseList(splitLines(text), start(text));
		return textEndOfSection(model, model.sections[section] as Section);
	};
	test("after the section's last row, an item or a text", () => {
		expect(endOf('- [ ] a\n- [ ] b\n')).toEqual({ afterItem: 1 });
		expect(endOf('- [ ] a\n\nT\n')).toEqual({ afterText: 2 });
		expect(endOf('- [ ] a\n\nT\n\n- [ ] b\n')).toEqual({ afterItem: 4 });
		expect(endOf('## H\n- [ ] a\n\nT\n## K\n', 1)).toEqual({ afterText: 3 });
	});
	test('under the heading of a section with no rows', () => {
		expect(endOf('- [ ] a\n## H\n## K\n', 1)).toEqual({ underHeading: 1 });
	});
	test('null for the part before the first heading with no items, where a paragraph is the list note', () => {
		expect(endOf('Note\n\n## H\n- [ ] a\n')).toBeNull();
		expect(endOf('')).toBeNull();
	});
});

describe('planTextDuplicate', () => {
	const dup = (text: string, at: number) => planTextDuplicate(text, start(text), at);
	test('copies the text right below itself, and every line below follows', () => {
		const plan = dup('- [ ] a\n\nT\n\n- [ ] b\n', 2);
		expect(plan?.next).toBe('- [ ] a\n\nT\n\nT\n\n- [ ] b\n');
		expect(plan?.copied).toBe(1);
		expect(plan && followLine(2, plan.edit)).toBe(2);
		expect(plan && followLine(4, plan.edit)).toBe(6);
	});
	test('copies every line of a text over several lines', () => {
		expect(dup('- [ ] a\n\nT1\nT2\n', 2)?.next).toBe('- [ ] a\n\nT1\nT2\n\nT1\nT2\n');
	});
	test('the copy loses its block id, which names one block', () => {
		expect(dup('- [ ] a\n\nT ^abc\n', 2)?.next).toBe('- [ ] a\n\nT ^abc\n\nT\n');
	});
	test('the copy loses a block id on a line of its own', () => {
		expect(dup('- [ ] a\n\nT1\nT2\n^abc\n', 2)?.next).toBe('- [ ] a\n\nT1\nT2\n^abc\n\nT1\nT2\n');
	});
	test('at the end of a file without a final newline, the copy ends the file the same way', () => {
		expect(dup('- [ ] a\n\nT', 2)?.next).toBe('- [ ] a\n\nT\n\nT');
	});
	test("keeps the file's line endings", () => {
		expect(dup(crlf('- [ ] a\n\nT\n'), 2)?.next).toBe(crlf('- [ ] a\n\nT\n\nT\n'));
	});
	test('null when no text starts on the line', () => {
		expect(dup('- [ ] a\n\nT\n', 0)).toBeNull();
	});
});
