import { describe, expect, test } from 'vitest';
import { blockLink, formatEmbeddedListBlock } from '../../src/core/block-source';

describe('blockLink', () => {
	test.each([
		['[[Groceries]]', 'Groceries'],
		['\n  [[Groceries]]  \n', 'Groceries'],
		['[[Groceries|Shop]]', 'Groceries'],
		['[[Lists/Groceries]]', 'Lists/Groceries'],
	])('reads the link from %j', (source, link) => {
		expect(blockLink(source)).toBe(link);
	});

	test.each(['', 'Groceries', '[[A]]\n[[B]]', '[[A]] and more'])('gives null for %j', (source) => {
		expect(blockLink(source)).toBeNull();
	});
});

describe('formatEmbeddedListBlock', () => {
	test('formats a fenced princelists block at the start of a line', () => {
		expect(formatEmbeddedListBlock('Groceries', true)).toBe('```princelists\n[[Groceries]]\n```\n');
	});

	test('prepends a newline when inserting mid-line', () => {
		expect(formatEmbeddedListBlock('Lists/Groceries', false)).toBe('\n```princelists\n[[Lists/Groceries]]\n```\n');
	});
});
