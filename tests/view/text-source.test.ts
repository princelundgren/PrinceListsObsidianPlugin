// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';

const { closeTextEditor } = vi.hoisted(() => ({ closeTextEditor: vi.fn() }));
vi.mock('../../src/view/fields', () => ({ closeListNote: () => {}, visitListNote: () => null, warnListNote: () => {} }));
vi.mock('../../src/view/text-editor', () => ({ closeTextEditor, warnText: () => {} }));

const { textSource } = await import('../../src/view/notes-source');

// The view's content with a field in it, and a field outside it, as the link search box a format
// button opens is.
function setUp() {
	const contentEl = document.body.appendChild(document.createElement('div'));
	const inside = contentEl.appendChild(document.createElement('input'));
	const outside = document.body.appendChild(document.createElement('input'));
	const view = { contentEl } as unknown as PrinceListView;
	return { view, source: textSource(view, { line: 2 }), inside, outside };
}

beforeEach(() => closeTextEditor.mockClear());

test('focus leaving the view, as for Add link\'s search box, keeps the text\'s editor and its visit', () => {
	const { source, outside } = setUp();
	source.close(outside);
	expect(closeTextEditor).not.toHaveBeenCalled();
});

test('focus moving elsewhere in the view closes the text\'s editor, keeping where focus goes', () => {
	const { view, source, inside } = setUp();
	source.close(inside);
	expect(closeTextEditor).toHaveBeenCalledWith(view, inside);
});

test('focus going to no element in the window closes the text\'s editor', () => {
	const { view, source } = setUp();
	source.close(null);
	expect(closeTextEditor).toHaveBeenCalledWith(view, null);
});
