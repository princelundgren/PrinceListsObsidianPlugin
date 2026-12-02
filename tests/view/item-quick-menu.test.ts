import { beforeEach, expect, test, vi } from 'vitest';
import type { Menu } from 'obsidian';
import type { ItemBlock } from '../../src/core/parse';
import type { PrinceListView } from '../../src/view/list-view';

// What the row's menu calls is recorded in order; revealing the card's buttons runs its `then` when
// the test says, as the notes editor's layout would.
const { calls, revealed } = vi.hoisted(() => ({ calls: [] as string[], revealed: [] as (() => void)[] }));
vi.mock('obsidian', () => ({ Notice: class {}, Platform: { isMobile: false, isPhone: false } }));
vi.mock('../../src/view/card', () => ({ openCard: () => calls.push('open card') }));
vi.mock('../../src/view/card-tags', () => ({ openTagField: () => calls.push('open tag field') }));
vi.mock('../../src/view/card-repeat', () => ({ openRepeatPopover: () => calls.push('open repeat popover') }));
vi.mock('../../src/view/card-tools', () => ({
	revealCardTools: (_view: unknown, then: () => void) => {
		calls.push('reveal buttons');
		revealed.push(then);
	},
}));
vi.mock('../../src/view/card-when', () => ({ whenClick: () => {}, WHEN_INPUT_CLASS: 'when' }));
vi.mock('../../src/view/line-edit', () => ({ queueLineEdit: () => {}, queueRemoveWhen: () => {} }));
vi.mock('../../src/view/tick', () => ({ queueTickAt: () => {} }));

const { itemQuickMenu } = await import('../../src/view/item-quick-menu');

beforeEach(() => {
	calls.length = 0;
	revealed.length = 0;
});

// Selects the entry titled `title` in the menu the row `- [ ] a` shows.
function choose(title: string): void {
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
	const view = { lines: () => [{ text: '- [ ] a' }] } as unknown as PrinceListView;
	const item = { titleLine: 0 } as ItemBlock;
	itemQuickMenu(view, item, {} as HTMLElement, { line: 0 }, menu as unknown as Menu);
	clicks.get(title)?.();
}

// Long notes can push the card's buttons out of the list's sight, and the tag field and the repeat popover sit at them.
test.each([
	['Tag…', 'open tag field'],
	['Repeat…', 'open repeat popover'],
])('%s brings the card\'s buttons into view before opening its tag field or repeat popover', (title, opened) => {
	choose(title);
	expect(calls).toEqual(['open card', 'reveal buttons']);
	revealed.forEach((then) => then());
	expect(calls).toEqual(['open card', 'reveal buttons', opened]);
});
