// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';

const { keys, edits } = vi.hoisted(() => ({
	keys: [] as ((evt: { target: unknown; isComposing?: boolean }) => boolean)[],
	edits: [] as [number, (text: string) => string][],
}));
// The modal as Obsidian documents it, with its content and scope, and open and close running onOpen and onClose.
vi.mock('obsidian', () => ({
	setIcon: () => {},
	Modal: class {
		contentEl = createDiv();
		scope = { register: (_modifiers: string[], _key: string, handler: (evt: { target: unknown; isComposing?: boolean }) => boolean) => keys.push(handler) };
		setTitle() {}
		open() { document.body.append(this.contentEl); (this as unknown as { onOpen(): void }).onOpen(); }
		close() { (this as unknown as { onClose(): void }).onClose(); }
	},
}));
vi.mock('../../src/view/tag-suggest', () => ({ stripTagOrder: () => ['pantry', 'frozen', 'dairy'] }));
vi.mock('../../src/view/line-edit', () => ({ queueLineEdit: (_view: unknown, line: number, edit: (text: string) => string) => edits.push([line, edit]) }));
vi.mock('../../src/view/dom', () => ({ addHiddenLabel: () => {}, targetOf: (evt: Event) => evt.target }));

const { closeTagSheet, drawTagSheet, openTagSheet } = await import('../../src/view/card-tag-sheet');

const lines = [{ text: '- [ ] Milk #pantry' }];
const restoreFocus = vi.fn();

function openSheet() {
	const view = {
		app: {},
		selected: 0,
		contentEl: document.body,
		tagSheet: null,
		lines: () => lines,
		parse: () => ({ lines, model: { sections: [] }, inherited: { list: [], bySection: [] } }),
	} as unknown as PrinceListView;
	openTagSheet(view, restoreFocus);
	return view;
}

// The write the last edit queued, as the view lands it: the line changes, and the redraw follows.
function land(view: PrinceListView): void {
	const [line, edit] = edits[edits.length - 1] as [number, (text: string) => string];
	lines[line] = { text: edit(lines[line]!.text) };
	drawTagSheet(view);
}

const texts = (els: NodeListOf<Element>) => Array.from(els, (el) => el.textContent);
const chips = () => texts(document.querySelectorAll('.princelists-card-tag'));
const choices = () => texts(document.querySelectorAll('.princelists-tag-sheet-choice'));
const click = (el: Element | null) => el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const type = (view: PrinceListView, value: string) => {
	const input = view.tagSheet!.input;
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
};

beforeEach(() => {
	document.body.replaceChildren();
	lines[0] = { text: '- [ ] Milk #pantry' };
	edits.length = 0;
	keys.length = 0;
	restoreFocus.mockClear();
});

describe("the card's tag sheet", () => {
	test("shows the item's tags and the list's other tags, with no field focused", () => {
		const view = openSheet();
		expect(chips()).toEqual(['#pantry']);
		expect(choices()).toEqual(['#frozen', '#dairy']);
		expect(document.activeElement).not.toBe(view.tagSheet?.input);
	});

	test('a tap on a tag adds it to the item, empties the field, and the sheet stays open and draws without it', () => {
		const view = openSheet();
		type(view, 'fro');
		click(document.querySelector('.princelists-tag-sheet-choice'));
		expect(edits.map(([line, edit]) => [line, edit('- [ ] Milk #pantry')])).toEqual([[0, '- [ ] Milk #pantry #frozen']]);
		expect(view.tagSheet?.input.value).toBe('');
		land(view);
		expect(chips()).toEqual(['#pantry', '#frozen']);
		expect(choices()).toEqual(['#dairy']);
		expect(view.tagSheet).not.toBeNull();
	});

	test('typing filters the list, and offers anything typed that is not there as a new tag', () => {
		const view = openSheet();
		type(view, 'da');
		expect(choices()).toEqual(['#dairy', 'New tag: #da']);
		type(view, 'pantry');
		expect(choices()).toEqual([]);
	});

	test('Enter in the field adds the first match and clears the field', () => {
		const view = openSheet();
		type(view, 'fro');
		expect(keys[0]?.({ target: view.tagSheet?.input })).toBe(false);
		expect(edits.map(([, edit]) => edit('- [ ] Milk'))).toEqual(['- [ ] Milk #frozen']);
		expect(view.tagSheet?.input.value).toBe('');
	});

	test('Enter adds the typed tag as new when nothing matches', () => {
		const view = openSheet();
		type(view, '#errands');
		keys[0]?.({ target: view.tagSheet?.input });
		expect(edits.map(([, edit]) => edit('- [ ] Milk'))).toEqual(['- [ ] Milk #errands']);
	});

	test('Enter in an empty field adds nothing, and Enter on another control is left to it', () => {
		const view = openSheet();
		expect(keys[0]?.({ target: view.tagSheet?.input })).toBe(false);
		expect(edits).toEqual([]);
		expect(keys[0]?.({ target: document.body })).toBe(true);
	});

	test("Enter while an input method composes is left to it", () => {
		const view = openSheet();
		type(view, 'fro');
		expect(keys[0]?.({ target: view.tagSheet?.input, isComposing: true })).toBe(true);
		expect(edits).toEqual([]);
	});

	test("a chip's × takes the tag off the item", () => {
		const view = openSheet();
		click(document.querySelector('.princelists-card-tag-remove'));
		expect(edits.map(([line, edit]) => [line, edit('- [ ] Milk #pantry #frozen')])).toEqual([[0, '- [ ] Milk #frozen']]);
		land(view);
		expect(chips()).toEqual([]);
		expect(choices()).toEqual(['#pantry', '#frozen', '#dairy']);
	});

	test('closing it sends focus to the tag button when it is nowhere, and not when it went elsewhere', () => {
		const view = openSheet();
		view.tagSheet?.modal.close();
		expect(view.tagSheet).toBeNull();
		expect(restoreFocus).toHaveBeenCalledOnce();

		restoreFocus.mockClear();
		const other = document.body.appendChild(document.createElement('button'));
		const reopened = openSheet();
		other.focus();
		reopened.tagSheet?.modal.close();
		expect(restoreFocus).not.toHaveBeenCalled();
	});

	test('closing it from the view leaves focus alone', () => {
		const view = openSheet();
		closeTagSheet(view);
		expect(view.tagSheet).toBeNull();
		expect(restoreFocus).not.toHaveBeenCalled();
	});
});
