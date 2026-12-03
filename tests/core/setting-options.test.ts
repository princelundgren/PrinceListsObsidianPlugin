import { expect, test } from 'vitest';
import { withDefaultOption } from '../../src/core/setting-options';

test('marks only the default option with (default) and keeps order', () => {
	const options = { none: 'None', red: 'Red', blue: 'Blue' };
	const marked = withDefaultOption(options, 'blue');
	expect(Object.entries(marked)).toEqual([
		['none', 'None'],
		['red', 'Red'],
		['blue', 'Blue (default)'],
	]);
	expect(options.blue).toBe('Blue');
});
