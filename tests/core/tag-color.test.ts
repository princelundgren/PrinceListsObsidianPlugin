import { expect, test } from 'vitest';
import { DEFAULT_TAG_COLOR, TAG_COLORS, tagColorOf } from '../../src/core/tag-color';

test('defaults to none, the muted outline', () => {
	expect(DEFAULT_TAG_COLOR).toBe('none');
});

test.each(TAG_COLORS)('keeps stored tag color %s', (color) => {
	expect(tagColorOf(color)).toBe(color);
});

test.each([undefined, null, '', 'gray', 42])('falls back to default for %p', (stored) => {
	expect(tagColorOf(stored)).toBe(DEFAULT_TAG_COLOR);
});
