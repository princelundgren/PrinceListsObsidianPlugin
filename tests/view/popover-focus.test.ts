import { describe, expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';

// Classes the module graph extends as it loads. The popovers' contents, labels and placing are stood
// in for: what's tested is how they take focus.
vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Modal: class {},
	Notice: class {},
	Platform: { isMobile: false, isPhone: false },
	setIcon: () => {},
}));
vi.mock('../../src/view/tag-suggest', () => ({ TagSuggest: class {} }));
vi.mock('../../src/view/repeat-modal', () => ({ RepeatModal: class {} }));
vi.mock('../../src/view/repeat-form', () => ({ REMOVE_CLASS: 'remove', SAVE_CLASS: 'save', buildRepeatForm: () => {}, readRepeatForm: () => null }));
vi.mock('../../src/view/dom', () => ({ addHiddenLabel: () => {}, labelBy: () => {}, targetOf: () => null }));
vi.mock('../../src/view/card-tools', () => ({ CARD_TOOLS_CLASS: 'princelists-card-tools', placeCardPopover: () => {} }));

const { openTagPopover } = await import('../../src/view/card-tags');
const { openRepeatPopover } = await import('../../src/view/card-repeat');

// An open card on the line `- [ ] a`, whose buttons row makes each popover's element and field with
// Obsidian's createDiv and createEl; every element found or made is the same fake, whose focus is
// the spy.
function openCard() {
	const focus = vi.fn();
	const el: Record<string, unknown> = { focus, setAttr: () => {} };
	const createDiv = vi.fn((_options?: { attr?: Record<string, unknown> }) => el);
	Object.assign(el, { closest: () => el, querySelector: () => el, createDiv, createEl: () => el });
	const view = {
		card: { el, editor: null },
		selected: 0,
		lines: () => [{ text: '- [ ] a' }],
		outsideChanges: 0,
		tagPopover: null,
		repeatPopover: null,
	} as unknown as PrinceListView;
	return { view, focus, createDiv };
}

// Focus would scroll the list to the popover before it's placed, while it still hangs in the card.
describe('opening a card popover', () => {
	test('focuses the tag field without scrolling the list', () => {
		const { view, focus } = openCard();
		openTagPopover(view);
		expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
	});

	test('names the repeat popover "Repeat", as a dialog', () => {
		const { view, createDiv } = openCard();
		openRepeatPopover(view);
		expect(createDiv.mock.calls[0]?.[0]?.attr).toMatchObject({ role: 'dialog', 'aria-label': 'Repeat' });
	});

	test('focuses the repeat form without scrolling the list', () => {
		const { view, focus } = openCard();
		openRepeatPopover(view);
		expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
	});
});
