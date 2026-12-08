// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { TagsPopoverTarget } from '../../src/view/tags-popover';
import type { PrinceListView } from '../../src/view/list-view';

const { opened, edits, inheritedFor } = vi.hoisted(() => ({
	inheritedFor: vi.fn(() => ['pantry']),
	opened: [] as TagsPopoverTarget[],
	edits: [] as [number, (text: string) => string][],
}));
vi.mock('../../src/view/tags-popover', () => ({ openTagsPopover: (_view: unknown, target: TagsPopoverTarget) => opened.push(target) }));
vi.mock('../../src/view/line-edit', () => ({ queueLineEdit: (_view: unknown, line: number, edit: (text: string) => string) => edits.push([line, edit]) }));
vi.mock('../../src/view/render-list', () => ({ ITEM_CLASS: 'princelists-item', LINE_ATTR: 'data-princelists-line' }));
// The heading above the item carries #pantry, which the item inherits.
vi.mock('../../src/core/inherited-tags', async (original) => ({
	...(await original<typeof import('../../src/core/inherited-tags')>()),
	inheritedFor,
}));

const { openRowTags } = await import('../../src/view/row-tags');

const ITEM = '- [ ] Milk #baking for cake #dairy';
const LINES = ['## Shop #pantry', ITEM];

function openOn(line: number) {
	const contentEl = document.createElement('div');
	// A list block in the list's notes draws its own rows with the same marks, ahead of the list's.
	const block = contentEl.appendChild(document.createElement('div'));
	block.className = 'princelists-block';
	const blockRow = block.appendChild(document.createElement('li'));
	blockRow.className = 'princelists-item';
	blockRow.setAttribute('data-princelists-line', '1');
	const row = contentEl.appendChild(document.createElement('li'));
	row.className = 'princelists-item';
	row.setAttribute('data-princelists-line', '1');
	const view = {
		text: LINES.join('\n'),
		contentEl,
		lines: () => LINES.map((text) => ({ text })),
		parse: () => ({ model: {}, inherited: {} }),
	} as unknown as PrinceListView;
	openRowTags(view, line);
	return { view, row, target: opened[opened.length - 1] as TagsPopoverTarget };
}

beforeEach(() => {
	opened.length = 0;
	edits.length = 0;
	inheritedFor.mockClear();
});

describe("a row's tag popover", () => {
	test('opens below its own row, left-aligned and highlighted, not a list block\'s, with the tags at the end of its title as chips', () => {
		const { row, target } = openOn(1);
		expect(target.anchor()).toBe(row);
		expect(target.side).toBe('below');
		expect(target.align).toBe('start');
		expect(target.highlight).toBe(true);
		expect(target.chips).toEqual([{ tag: 'dairy', text: '#dairy' }]);
	});

	test('suggests no tag the item has or inherits', () => {
		const { target } = openOn(1);
		expect([...target.tagsToLeaveOut()].sort()).toEqual(['baking', 'dairy', 'pantry']);
		expect(inheritedFor).toHaveBeenCalledWith(expect.anything(), expect.anything(), 1);
	});

	test("a pick adds a tag to the item's line, and a × takes one off", () => {
		const { target } = openOn(1);
		target.add('fridge');
		target.remove('dairy');
		expect(edits.map(([line, edit]) => [line, edit(ITEM)])).toEqual([
			[1, '- [ ] Milk #baking for cake #dairy #fridge'],
			[1, '- [ ] Milk #baking for cake'],
		]);
	});

	test('goes stale once the Markdown changes, and has nothing to sit against when the row is not drawn', () => {
		const { view, target } = openOn(1);
		expect(target.isStale()).toBe(false);
		(view as { text: string }).text += '\n- [ ] Eggs';
		expect(target.isStale()).toBe(true);
		expect(openOn(0).target.anchor()).toBeNull();
	});
});
