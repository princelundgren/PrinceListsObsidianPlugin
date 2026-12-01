import { expect, test, vi } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import type { PrinceListView } from '../../src/view/list-view';

const { notices } = vi.hoisted(() => ({ notices: [] as string[] }));

// Classes the module graph extends as it loads, and a Notice that records what it says.
vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Modal: class {},
	Notice: class {
		constructor(message: string) {
			notices.push(message);
		}
	},
	Platform: {},
}));
// The Undo button, pressed as soon as it's offered.
vi.mock('../../src/view/delete', () => ({ showUndoNotice: (_message: string, onUndo: () => void) => onUndo() }));

const { offerGroupUndo } = await import('../../src/view/group-write');

test("a group action's Undo after a later edit in the list says the list changed since, not elsewhere", async () => {
	const tasks: Promise<void>[] = [];
	const view = {
		file: {},
		viewClosed: false,
		text: '- [x] a\n- [x] b\n- [x] c\n',
		editing: new ListEditing(() => 0),
		enqueue: (task: () => Promise<void>) => {
			const run = task();
			tasks.push(run);
			return run;
		},
	} as unknown as PrinceListView;

	offerGroupUndo(view, '2 items ticked.', '- [ ] a\n- [ ] b\n- [x] c\n', '- [x] a\n- [x] b\n- [ ] c\n');
	await Promise.all(tasks);

	expect(notices).toEqual(["This list changed since then, so it can't be undone."]);
});
