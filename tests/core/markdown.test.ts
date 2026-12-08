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
		expect(elapsed).toBeLessThan(200);
	});

	test('preserves no-break spaces inside indented code blocks when < is also present', () => {
		const input = '    <a x=\u00a0\u00a0>\n';
		const doc = parseMarkdown(input);
		expect(doc.firstChild?.type).toBe('code_block');
		expect(doc.firstChild?.literal).toBe('<a x=\u00a0\u00a0>\n');
	});
});
