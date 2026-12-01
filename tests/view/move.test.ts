import { describe, expect, test, vi } from 'vitest';
import { CollapsedHeadings } from '../../src/core/collapsed';
import { ListEditing } from '../../src/core/editing';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import { contentStartLine } from '../../src/obsidian/marker';
import type { PrinceListView } from '../../src/view/list-view';

// The write takes whatever the move plans, and leaves the view's lines where they were: what's tested
// is whether the landing section opens, not the write.
// Classes the module graph extends as it loads, and a list with no frontmatter.
vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Modal: class {},
	Notice: class {},
	Platform: {},
	getFrontMatterInfo: () => ({ exists: false }),
}));
vi.mock('../../src/view/write', () => ({
	CHANGED_ELSEWHERE_NOTICE: '',
	writePlanned: async (view: PrinceListView, plan: (text: string) => unknown) => plan(view.text),
}));
vi.mock('../../src/view/delete', () => ({ showUndoNotice: () => {} }));

const { queueGroupMove, queueMove } = await import('../../src/view/move');

// Line 0 is a, 1 the heading B, 2 b, 3 the heading C, 4 c.
const TEXT = '- [ ] a\n## B\n- [ ] b\n## C\n- [ ] c\n';

function viewWith(collapsed: number) {
	const editing = new ListEditing(contentStartLine);
	editing.text = TEXT;
	const tasks: Promise<void>[] = [];
	const view = {
		file: {},
		viewClosed: false,
		text: TEXT,
		editing,
		collapsed: new CollapsedHeadings(editing),
		parse: () => ({ model: parseList(splitLines(TEXT), contentStartLine(TEXT)) }),
		render: () => {},
		enqueue: (task: () => Promise<void>) => {
			const run = task();
			tasks.push(run);
			return run;
		},
	};
	view.collapsed.toggle(collapsed);
	const collapsedNow = async () => {
		await Promise.all(tasks);
		return [...view.collapsed.lines()];
	};
	return { view: view as unknown as PrinceListView, collapsedNow };
}

describe('Move to heading…', () => {
	test('opens the collapsed section the items land in', async () => {
		const { view, collapsedNow } = viewWith(3);
		queueGroupMove(view, [0], { endOf: 3 }, '1 item moved.');
		expect(await collapsedNow()).toEqual([]);
	});

	test('leaves the section collapsed when the move changes nothing', async () => {
		const { view, collapsedNow } = viewWith(1);
		queueGroupMove(view, [2], { endOf: 1 }, '1 item moved.');
		expect(await collapsedNow()).toEqual([1]);
	});
});

describe('an item dropped under a heading', () => {
	test('opens the collapsed section it lands in', async () => {
		const { view, collapsedNow } = viewWith(1);
		queueMove(view, 4, { firstUnder: 1 });
		expect(await collapsedNow()).toEqual([]);
	});

	test('leaves the section collapsed when the move changes nothing', async () => {
		const { view, collapsedNow } = viewWith(1);
		queueMove(view, 2, { firstUnder: 1 });
		expect(await collapsedNow()).toEqual([1]);
	});
});
