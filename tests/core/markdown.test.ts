import { describe, expect, test } from 'vitest';
import { drawnBlocks } from '../../src/core/drawn-blocks';
import { parseMarkdown } from '../../src/core/markdown';

describe('parseMarkdown (#391)', () => {
	test('parses an unclosed HTML tag followed by thousands of no-break spaces in milliseconds', () => {
		const input = '<a x=' + '\u00a0'.repeat(4000) + '\n';
		const start = performance.now();
		const blocks = drawnBlocks(input);
		const elapsed = performance.now() - start;
		expect(blocks).toEqual([]);
		expect(elapsed).toBeLessThan(2000);
	});

	test('preserves no-break spaces inside indented code blocks when < is also present', () => {
		const input = '    <a x=\u00a0\u00a0>\n';
		const doc = parseMarkdown(input);
		expect(doc.firstChild?.type).toBe('code_block');
		expect(doc.firstChild?.literal).toBe('<a x=\u00a0\u00a0>\n');
	});

	test('preserves mixed non-ASCII spaces across CR line endings, inline nodes, and PUA text', () => {
		const blocks = drawnBlocks('hello\r\r    <a x=\u00a0\u3000\uE000>\r');
		expect(blocks).toEqual([{ lines: { start: 2, end: 3 }, kind: 'code', markdown: '    <a x=\u00a0\u3000\uE000>' }]);

		const doc = parseMarkdown('a\u3000<\nb\u00a0');
		const para = doc.firstChild;
		expect(para?.firstChild?.literal).toBe('a\u3000');
		expect(para?.lastChild?.literal).toBe('b\u00a0');
	});
});
