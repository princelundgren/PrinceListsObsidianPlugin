import { describe, expect, test } from 'vitest';
import { UnsafeEditError } from '../../src/core/edit-check';
import { joinLines } from '../../src/core/lines';
import { changedLines, spanLines } from '../../src/core/notes-lines';
import { openTextVisit } from '../../src/core/notes-visit';
import { textBlockAt, type TextBlock } from '../../src/core/parse';
import { saveTextLines } from '../../src/core/text-lines';
import { crlf, list } from './edit-helpers';

// The notes editor on the text that starts on `start`, saving each change as changedLines gives it.
function textEditor(text: string, start: number) {
	let file = text;
	const opened = list(text);
	let span = openTextVisit(textBlockAt(opened.model, start) as TextBlock).piece;
	let held = spanLines(opened.lines, span).join('\n');
	return {
		get file() {
			return file;
		},
		type(next: string) {
			const change = changedLines(held, next);
			if (!change) throw new Error('Nothing changed');
			const { lines, model } = list(file);
			const saved = saveTextLines(lines, model, span, change);
			file = joinLines(saved.lines);
			span = saved.span;
			held = next;
			return saved;
		},
	};
}

describe('saveTextLines', () => {
	test("replaces only the paragraph's lines", () => {
		const editor = textEditor('- [ ] a\n\nSep\n\n- [ ] b\n', 2);
		editor.type('Frozen');
		expect(editor.file).toBe('- [ ] a\n\nFrozen\n\n- [ ] b\n');
	});

	test('emptying it keeps the empty lines around it, so what is typed next is a text again', () => {
		const editor = textEditor('- [ ] a\n\nSep\n\n- [ ] b\n', 2);
		editor.type('');
		expect(editor.file).toBe('- [ ] a\n\n\n- [ ] b\n');
		editor.type('X');
		expect(editor.file).toBe('- [ ] a\n\nX\n\n- [ ] b\n');
	});

	test('a line typed as an item saves as one', () => {
		const editor = textEditor('- [ ] a\n\nSep\n\n- [ ] b\n', 2);
		editor.type('- [ ] c');
		expect(editor.file).toBe('- [ ] a\n\n- [ ] c\n\n- [ ] b\n');
	});

	test('an empty line typed in the middle saves two paragraphs', () => {
		const editor = textEditor('- [ ] a\n\nSep\n\n- [ ] b\n', 2);
		editor.type('Sep\n\nMore');
		expect(editor.file).toBe('- [ ] a\n\nSep\n\nMore\n\n- [ ] b\n');
	});

	test.each([
		['among items', '- [ ] a\n\nSep\n\n- [ ] b\n'],
		['at the end of the file', '- [ ] a\n\nSep\n'],
	])('a block left open is refused %s', (_, text) => {
		const editor = textEditor(text, 2);
		expect(() => editor.type('```')).toThrow(UnsafeEditError);
		expect(editor.file).toBe(text);
	});

	test('a text at the end of a file without a final newline keeps none', () => {
		const editor = textEditor('- [ ] a\n\nSep', 2);
		editor.type('Sep\nmore');
		expect(editor.file).toBe('- [ ] a\n\nSep\nmore');
	});

	test("keeps the file's line endings", () => {
		const editor = textEditor(crlf('- [ ] a\n\nSep\n\n- [ ] b\n'), 2);
		editor.type('Sep\nmore');
		expect(editor.file).toBe(crlf('- [ ] a\n\nSep\nmore\n\n- [ ] b\n'));
	});

	test('returns the first line it wrote and the lines the editor now holds', () => {
		const editor = textEditor('- [ ] a\n\nSep\nline\n\n- [ ] b\n', 2);
		const saved = editor.type('Sep\nline!\nnew');
		expect(saved.from).toBe(3);
		expect(saved.span.range).toEqual({ start: 2, end: 5 });
	});
});
