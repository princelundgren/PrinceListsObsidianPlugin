import { beforeEach, describe, expect, test, vi } from 'vitest';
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
const { written } = vi.hoisted(() => ({ written: [] as unknown[] }));
vi.mock('../../src/view/write', () => ({
	CHANGED_ELSEWHERE_NOTICE: '',
	writePlanned: async (view: PrinceListView, plan: (text: string) => unknown) => {
		const planned = plan(view.text);
		written.push(planned);
		return planned;
	},
}));
vi.mock('../../src/view/delete', () => ({ showUndoNotice: () => {} }));

const { aimCarried, queueDrop, queueGroupMove, queueMove } = await import('../../src/view/move');
const { planTextMove } = await import('../../src/core/text-actions');

// Line 0 is a, 1 the heading B, 2 b, 3 the heading C, 4 c.
const TEXT = '- [ ] a\n## B\n- [ ] b\n## C\n- [ ] c\n';

// `queued` holds back the view's queue until it resolves, as a write in progress does.
function viewWith(collapsed: number | null, text = TEXT, queued: Promise<void> = Promise.resolve()) {
	const editing = new ListEditing(contentStartLine);
	editing.text = text;
	const tasks: Promise<void>[] = [];
	const view = {
		file: {},
		viewClosed: false,
		get text() {
			return editing.text;
		},
		editing,
		collapsed: new CollapsedHeadings(editing),
		parse: () => ({ model: parseList(splitLines(editing.text), contentStartLine(editing.text)) }),
		render: () => {},
		offerGroupUndo: () => {},
		enqueue: (task: () => Promise<void>) => {
			const run = queued.then(task);
			tasks.push(run);
			return run;
		},
	};
	if (collapsed !== null) view.collapsed.toggle(collapsed);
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

beforeEach(() => {
	written.length = 0;
});

describe('a dragged text', () => {
	// Line 0 is a, 2 the text, 4 b, 5 the heading C, 6 c.
	const LIST = '- [ ] a\n\nSep\n\n- [ ] b\n## C\n- [ ] c\n';
	const shown = [
		{ line: 0, kind: 'item' },
		{ line: 2, kind: 'text' },
		{ line: 4, kind: 'item' },
		{ line: 5, kind: 'heading' },
		{ line: 6, kind: 'item' },
	] as const;

	test('aims where a text drops: after the item it is dropped below', () => {
		expect(aimCarried(shown, { line: 2, kind: 'text' }, null, { line: 6, below: true })).toEqual({
			text: { place: { afterItem: 6 }, line: 6, above: false },
		});
	});

	test('writes the move planTextMove plans for its place', async () => {
		const { view, collapsedNow } = viewWith(null, LIST);
		queueDrop(view, 2, { text: { place: { afterItem: 6 }, line: 6, above: false } });
		await collapsedNow();
		expect(written).toEqual([planTextMove(LIST, 0, 2, { afterItem: 6 })]);
		expect(written[0]).not.toBeNull();
	});

	test('follows the text and its place through a change that lands before the drop', async () => {
		let landed = () => {};
		const { view, collapsedNow } = viewWith(null, LIST, new Promise((resolve) => (landed = resolve)));
		queueDrop(view, 2, { text: { place: { afterItem: 6 }, line: 6, above: false } });
		const added = `- [ ] new\n${LIST}`;
		view.editing.outsideChange(added);
		landed();
		await collapsedNow();
		expect(written).toEqual([planTextMove(added, 0, 3, { afterItem: 7 })]);
		expect(written[0]).not.toBeNull();
	});

	test('dropped under a collapsed heading, opens its section', async () => {
		const { view, collapsedNow } = viewWith(5, LIST);
		queueDrop(view, 2, { text: { place: { underHeading: 5 }, line: 5, above: false } });
		expect(await collapsedNow()).toEqual([]);
	});
});
