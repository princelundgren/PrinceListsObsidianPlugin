// @vitest-environment jsdom
import './obsidian-dom';
import { describe, expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';
import type { TagsPopoverTarget } from '../../src/view/tags-popover';

vi.mock('obsidian', () => ({ setIcon: () => {} }));
vi.mock('../../src/view/tag-suggest', () => ({ TagSuggest: class { close() {} } }));
vi.mock('../../src/view/select', () => ({ focusList: () => {} }));
vi.mock('../../src/view/dom', () => ({ addHiddenLabel: (el: HTMLElement) => el.createSpan(), targetOf: () => null }));

const { buildTagsPopover, closeTagsPopover, openTagsPopover } = await import('../../src/view/tags-popover');

// jsdom lays nothing out, so each element's box is given: a 600 px high, 440 px wide view, and an
// anchor 400 px wide whose top is 500 px down and whose end is 20 px from the view's.
function rect(top: number, right: number, bottom: number, left: number): DOMRect {
	return { top, right, bottom, left, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) };
}

function openOn(
	options: Partial<Pick<TagsPopoverTarget, 'side' | 'width' | 'align' | 'highlight'>> = {},
	boxes: { anchor?: DOMRect; popoverHeight?: number } = {},
) {
	const containerEl = createDiv();
	containerEl.getBoundingClientRect = () => rect(0, 440, 600, 0);
	const anchor = containerEl.createDiv();
	anchor.getBoundingClientRect = () => boxes.anchor ?? rect(500, 420, 560, 20);
	anchor.scrollIntoView = () => {};
	const view = { containerEl, listScrollEl: createDiv(), registerDomEvent: () => {} } as unknown as PrinceListView;
	buildTagsPopover(view);
	const popover = containerEl.querySelector<HTMLElement>('.princelists-selection-tag-popover')!;
	if (boxes.popoverHeight !== undefined) popover.getBoundingClientRect = () => rect(0, 200, boxes.popoverHeight!, 0);
	openTagsPopover(view, {
		label: 'Tag the selection',
		anchor: () => anchor,
		side: 'above',
		...options,
		button: null,
		chips: [],
		tagsToLeaveOut: () => [],
		add: () => {},
		remove: () => {},
		isStale: () => false,
	});
	return { view, anchor, popover };
}

describe('the tag popover', () => {
	test('a target as wide as its anchor puts it over the whole anchor, its end and width the anchor\'s', () => {
		const { popover } = openOn({ width: 'anchor' });

		expect(popover.hasClass('princelists-tags-popover-anchor-width')).toBe(true);
		expect(popover.hasClass('princelists-tags-popover-start')).toBe(false);
		expect(popover.style.getPropertyValue('--princelists-tag-popover-width')).toBe('400px');
		expect(popover.style.getPropertyValue('--princelists-tag-popover-end')).toBe('20px');
		expect(popover.style.getPropertyValue('--princelists-tag-popover-bottom')).toBe('100px');
	});

	test('any other target keeps the popover\'s own width', () => {
		const { popover } = openOn();

		expect(popover.hasClass('princelists-tags-popover-anchor-width')).toBe(false);
		expect(popover.hasClass('princelists-tags-popover-start')).toBe(false);
		expect(popover.style.getPropertyValue('--princelists-tag-popover-width')).toBe('');
	});

	test('a start-aligned target lines up with the anchor\'s left edge', () => {
		const { popover } = openOn({ align: 'start' });

		expect(popover.hasClass('princelists-tags-popover-start')).toBe(true);
		expect(popover.style.getPropertyValue('--princelists-tag-popover-start')).toBe('20px');
	});

	test('a below target stays below while it fits, even in the bottom half, and flips above when it does not', () => {
		const fits = openOn({ side: 'below' }, { anchor: rect(430, 420, 460, 20), popoverHeight: 60 });
		expect(fits.popover.hasClass('princelists-tags-popover-below')).toBe(true);

		const tight = openOn({ side: 'below' }, { anchor: rect(530, 420, 560, 20), popoverHeight: 60 });
		expect(tight.popover.hasClass('princelists-tags-popover-below')).toBe(false);
	});

	test('a highlighted target marks its anchor while open and clears it on close', () => {
		const { view, anchor } = openOn({ highlight: true });
		expect(anchor.hasClass('princelists-tags-target')).toBe(true);

		closeTagsPopover(view);
		expect(anchor.hasClass('princelists-tags-target')).toBe(false);
	});
});
