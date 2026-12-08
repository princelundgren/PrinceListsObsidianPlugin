import { describe, expect, test } from 'vitest';
import { addMenuPlaces } from '../../src/core/add-menu';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';

function placesFor(markdown: string, selected: number | null, excludeLine: number | null = null) {
	const model = parseList(splitLines(markdown), 0);
	return addMenuPlaces(model, selected, excludeLine);
}

describe('addMenuPlaces', () => {
	test('places heading at first and omits text in an empty list', () => {
		expect(placesFor('', null)).toEqual({ heading: 'first', text: null });
	});

	test('places heading at first and text after the first loose item when there are no headings', () => {
		expect(placesFor('- [ ] One\n- [ ] Two\n', null)).toEqual({
			heading: 'first',
			text: { afterItem: 0 },
		});
	});

	test('places heading at first and text after the first loose item when loose items precede headings', () => {
		const md = '- [ ] Loose\n\n## First\n- [ ] A\n\n## Second\n- [ ] B\n';
		expect(placesFor(md, null)).toEqual({
			heading: 'first',
			text: { afterItem: 0 },
		});
	});

	test('places heading at first and text under the first heading when there are no loose items', () => {
		const md = '## First\n- [ ] A\n\n## Second\n- [ ] B\n';
		expect(placesFor(md, null)).toEqual({
			heading: 'first',
			text: { underHeading: 0 },
		});
	});

	test('places text under an empty first heading', () => {
		const md = '## Empty\n';
		expect(placesFor(md, null)).toEqual({
			heading: 'first',
			text: { underHeading: 0 },
		});
	});

	test('places heading and text below the selected item when one is open', () => {
		const md = '- [ ] First\n- [ ] Second\n\n## Later\n- [ ] Third\n';
		expect(placesFor(md, 0)).toEqual({
			heading: { afterItem: 0 },
			text: { afterItem: 0 },
		});
	});

	test('falls back to the top of the list when selected is not an item', () => {
		const md = '## Section\n- [ ] Item\n';
		expect(placesFor(md, 0)).toEqual({
			heading: 'first',
			text: { underHeading: 0 },
		});
	});

	test('skips an excluded brand-new empty item when choosing text placement', () => {
		expect(placesFor('- [ ] \n', 0, 0)).toEqual({ heading: 'first', text: null });
		expect(placesFor('- [ ] \n- [ ] Real\n', 0, 0)).toEqual({ heading: 'first', text: { afterItem: 1 } });
		expect(placesFor('- [ ] \n\n## Section\n', 0, 0)).toEqual({ heading: 'first', text: { underHeading: 2 } });
	});
});
