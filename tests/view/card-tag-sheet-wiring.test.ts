// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Card } from '../../src/view/card';
import type { PrinceListView } from '../../src/view/list-view';

// What the card does with an open tag sheet, with every module it calls stood in for.
const { calls } = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('obsidian', () => ({ Notice: class { constructor() { calls.push('notice'); } }, setIcon: () => {} }));
vi.mock('../../src/view/card-tag-sheet', () => ({
	closeTagSheet: () => calls.push('close sheet'),
	drawTagSheet: () => calls.push('draw sheet'),
}));
vi.mock('../../src/view/card-repeat', () => ({ buildRepeatButton: () => {}, closeRepeatPopover: () => {}, isInRepeatPopover: () => false, showRepeatButton: () => {} }));
vi.mock('../../src/view/card-tags', () => ({ buildCardTags: () => {}, buildTagButton: () => {}, closeTagField: () => calls.push('close field'), showCardTags: () => {} }));
vi.mock('../../src/view/card-tools', () => ({ CARD_TOOLS_CLASS: 'tools' }));
vi.mock('../../src/view/card-when', () => ({ buildWhenButton: () => {}, showWhen: () => {} }));
vi.mock('../../src/view/date-selector', () => ({ closeDateSelector: () => {}, isInDateSelector: () => false, refreshDateSelector: () => {} }));
vi.mock('../../src/view/add-button', () => ({ syncNewItemButton: () => {} }));
vi.mock('../../src/view/dom', () => ({ addHiddenLabel: () => {}, fitHeight: () => {}, HIDDEN_LABEL_CLASS: 'hidden-label' }));
vi.mock('../../src/view/fields', () => ({ FIELD_CLASS: 'field', keepOneLine: () => {} }));
vi.mock('../../src/view/filter', () => ({ findOf: () => null }));
vi.mock('../../src/view/list-follow', () => ({ handleTyped: () => {} }));
vi.mock('../../src/view/notes-editor', () => ({ lockNotesEditor: () => {}, showNotesEditor: () => null }));
vi.mock('../../src/view/notes-find', () => ({ showNotesFind: () => {} }));
vi.mock('../../src/view/notes-source', () => ({ cardNotesSource: () => null }));
vi.mock('../../src/view/own-rows', () => ({ ownElement: () => null }));
vi.mock('../../src/view/render-list', () => ({
	addTickZone: () => {}, buildRow: () => {}, CHECKBOX_CLASS: 'checkbox', ITEM_CLASS: 'item', ITEM_TITLE_CLASS: 'title', LINE_ATTR: 'data-line', rowFilter: () => null, setLine: () => {}, showDone: () => {},
}));
vi.mock('../../src/view/write', () => ({ CHANGED_ELSEWHERE_NOTICE: 'changed', showLostTypingNotice: () => {}, UNSAFE_EDIT_NOTICE: 'unsafe', writeAction: () => {} }));

const { cardLost, refreshCard } = await import('../../src/view/card');

beforeEach(() => {
	calls.length = 0;
});

// A card whose item the lines no longer hold, in a view whose tag sheet may be open.
function cardIn(tagSheet: boolean): { view: PrinceListView; card: Card } {
	const card = { el: document.body.createDiv(), lostAt: null, editor: null } as unknown as Card;
	const view = {
		card,
		tagSheet: tagSheet ? {} : null,
		repeatPopover: null,
		lines: () => [],
		editing: { selected: 0, close: () => calls.push('end editing'), selectedTitle: () => '' },
	} as unknown as PrinceListView;
	return { view, card };
}

test('a card redraws its tag sheet when it refreshes', () => {
	const { view, card } = cardIn(true);
	refreshCard(view, card);
	expect(calls).toContain('draw sheet');
});

test('an outside change that takes the item closes the card and its tag sheet, with the notice', () => {
	const { view, card } = cardIn(true);
	cardLost(view, card, 0);
	expect(calls).toEqual(['notice', 'close field', 'close sheet', 'end editing']);
	expect(view.card).toBeNull();
});

test('without a tag sheet or focus, the card just ends, with no notice', () => {
	const { view, card } = cardIn(false);
	cardLost(view, card, 0);
	expect(calls).toEqual(['close field', 'close sheet', 'end editing']);
});
