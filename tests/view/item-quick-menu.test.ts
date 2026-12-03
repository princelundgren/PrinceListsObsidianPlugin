import { beforeEach, expect, test, vi } from 'vitest';
import type { Menu } from 'obsidian';
import type { ItemBlock } from '../../src/core/parse';
import type { PrinceListView } from '../../src/view/list-view';

// What the row's menu calls is recorded in order; revealing the card's buttons runs its `then` when
// the test says, as the notes editor's layout would.
const { calls, revealed } = vi.hoisted(() => ({ calls: [] as string[], revealed: [] as (() => void)[] }));
const TIMED = '- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04';
vi.mock('obsidian', () => ({ Notice: class {}, Platform: { isMobile: false, isPhone: false } }));
vi.mock('../../src/view/card', () => ({ openCard: () => calls.push('open card') }));
vi.mock('../../src/view/card-repeat', () => ({ openRepeatPopover: () => calls.push('open repeat popover') }));
vi.mock('../../src/view/card-tools', () => ({
	revealCardTools: (_view: unknown, then: () => void) => {
		calls.push('reveal buttons');
		revealed.push(then);
	},
}));
vi.mock('../../src/view/date-selector', () => ({ openDateSelector: () => calls.push('open date selector') }));
vi.mock('../../src/view/line-edit', () => ({
	queueLineEdit: (_view: unknown, _line: number, change: (text: string) => string) => calls.push(change(TIMED)),
	queueRemoveWhen: () => {},
}));
vi.mock('../../src/view/row-tags', () => ({ openRowTags: (_view: unknown, line: number) => calls.push(`open row tags ${line}`) }));
vi.mock('../../src/view/tick', () => ({ queueTickAt: () => {} }));

const { itemQuickMenu } = await import('../../src/view/item-quick-menu');

beforeEach(() => {
	calls.length = 0;
	revealed.length = 0;
});

// Selects the entry titled `title` in the menu the row `text` shows, and returns every entry's title.
function choose(title: string, text = '- [ ] a'): string[] {
	const clicks = new Map<string, () => void>();
	const menu = {
		addItem(build: (entry: unknown) => void) {
			let name = '';
			const entry = {
				setTitle: (text: string) => ((name = text), entry),
				setIcon: () => entry,
				onClick: (click: () => void) => (clicks.set(name, click), entry),
			};
			build(entry);
			return menu;
		},
		addSeparator: () => menu,
	};
	const view = { lines: () => [{ text }] } as unknown as PrinceListView;
	const item = { titleLine: 0 } as ItemBlock;
	itemQuickMenu(view, item, {} as HTMLElement, { line: 0 }, menu as unknown as Menu);
	clicks.get(title)?.();
	return [...clicks.keys()];
}

// Long notes can push the card's buttons out of the list's sight, and the popovers sit at them.
test.each([
	['Repeat…', 'open repeat popover'],
	['Set date…', 'open date selector'],
])('%s brings the card\'s buttons into view before opening its popover', (title, opened) => {
	choose(title);
	expect(calls).toEqual(['open card', 'reveal buttons']);
	revealed.forEach((then) => then());
	expect(calls).toEqual(['open card', 'reveal buttons', opened]);
});

test("Tag… opens the row's tag popover, with no card", () => {
	choose('Tag…');
	expect(calls).toEqual(['open row tags 0']);
});

test('Remove time shows only for an item with a time, and removes it', () => {
	expect(choose('')).not.toContain('Remove time');
	expect(choose('Remove time', TIMED)).toContain('Remove time');
	expect(calls).toEqual(['- [ ] a ⏳ 2026-12-04']);
});
