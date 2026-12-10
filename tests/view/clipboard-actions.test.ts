// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import { serialQueue } from '../../src/core/queue';
import { RowSelection } from '../../src/core/selection';
import type { SelectionHost } from '../../src/view/selection-host';

const state = vi.hoisted(() => ({
	notices: [] as string[],
	menus: [] as { clicks: Map<string, () => void>; hide: () => void }[],
	groupActions: [] as { rows: readonly number[]; message: string; onWritten?: () => void }[],
	groupMoves: [] as { rows: readonly number[]; place: unknown }[],
	clipText: '',
	clipWriteFail: false,
	clipReadFail: false,
}));

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false, isPhone: false },
	getFrontMatterInfo: (text: string) => {
		const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
		if (!m) return { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
		return { exists: true, frontmatter: m[1] ?? '', from: 4, to: 4 + (m[1]?.length ?? 0), contentStart: m[0].length };
	},
	parseYaml: (yaml: string) => (yaml.includes('princelists: true') ? { princelists: true } : {}),
	Notice: class {
		constructor(msg: string) {
			state.notices.push(msg);
		}
	},
	Menu: class {
		clicks = new Map<string, () => void>();
		hides: (() => void)[] = [];
		constructor() {
			state.menus.push({ clicks: this.clicks, hide: () => this.hides.forEach((h) => h()) });
		}
		addItem(cb: (item: unknown) => void) {
			let title = '';
			const item = {
				setTitle: (t: string) => {
					title = t;
					return item;
				},
				setIcon: () => item,
				onClick: (fn: () => void) => {
					this.clicks.set(title, fn);
					return item;
				},
			};
			cb(item);
			return this;
		}
		addSeparator() {
			return this;
		}
		onHide(fn: () => void) {
			this.hides.push(fn);
		}
		showAtPosition() {
			return this;
		}
	},
}));

vi.mock('../../src/view/card', () => ({ closeCard: () => {} }));
vi.mock('../../src/view/collapse', () => ({ expandLanded: () => {} }));
vi.mock('../../src/view/menu-press', () => ({ showViewMenu: (_v: unknown, _m: unknown, show: () => void) => show() }));
vi.mock('../../src/view/select', () => ({ clearSelection: (v: { selection: RowSelection }) => v.selection.clear() }));
vi.mock('../../src/view/group-write', () => ({
	queueGroupAction: (_view: unknown, rows: readonly number[], _plan: unknown, msg: () => string, _opens?: unknown, onWritten?: () => void) => {
		state.groupActions.push({ rows, message: msg(), onWritten });
	},
}));
vi.mock('../../src/view/move', () => ({
	queueGroupMove: (_view: unknown, rows: readonly number[], place: unknown) => {
		state.groupMoves.push({ rows, place });
	},
}));

const { copyItems, copyTextBlock, cutItems, cutTextBlock, duplicateOpenItem, openSingleMoveHeadingMenu, pasteAt } = await import(
	'../../src/view/clipboard-actions'
);

const FRONT = '---\nprincelists: true\n---\n';

function makeView(text: string) {
	const editing = new ListEditing(() => 3);
	editing.text = text;
	const selection = new RowSelection(editing);
	const contentEl = document.body.createDiv();
	const clipboard = {
		writeText: async (t: string) => {
			if (state.clipWriteFail) throw new Error('denied');
			state.clipText = t;
		},
		readText: async () => {
			if (state.clipReadFail) throw new Error('denied');
			return state.clipText;
		},
	};
	Object.defineProperty(contentEl, 'win', { value: { navigator: { clipboard } } });
	let disk = text;
	const file = { path: 'List.md', basename: 'List', parent: { path: '/' } };
	const view = {
		app: {
			vault: {
				process: async (_f: unknown, fn: (cur: string) => string) => {
					disk = fn(disk);
					return disk;
				},
			},
		},
		file,
		editing,
		selection,
		selecting: false,
		get text() {
			return editing.text;
		},
		lines: () => splitLines(editing.text),
		parse: () => ({ model: parseList(splitLines(editing.text), 3) }),
		save: async () => {},
		render: () => {},
		rereadText: (t: string) => {
			editing.text = t;
		},
		offerGroupUndo: (msg: string) => state.notices.push(msg),
		enqueue: serialQueue((err) => {
			throw err;
		}),
		viewClosed: false,
		card: null,
		selected: null,
		contentEl,
	} as unknown as SelectionHost;
	return { view, getDisk: () => disk };
}

beforeEach(() => {
	state.notices.length = 0;
	state.menus.length = 0;
	state.groupActions.length = 0;
	state.groupMoves.length = 0;
	state.clipText = '';
	state.clipWriteFail = false;
	state.clipReadFail = false;
});

describe('clipboard-actions', () => {
	test('copyItems writes raw Markdown and notices; handles clipboard failure', async () => {
		const { view } = makeView(`${FRONT}- [ ] Milk\n    Oat\n`);
		expect(await copyItems(view, [3])).toBe(true);
		expect(state.clipText).toBe('- [ ] Milk\n    Oat');
		expect(state.notices).toContain('1 item copied.');

		state.clipWriteFail = true;
		expect(await copyItems(view, [3])).toBe(false);
		expect(state.notices).toContain("Couldn't copy to the clipboard.");
	});

	test('cutItems writes clipboard first and deletes nothing on clipboard failure', async () => {
		const { view } = makeView(`${FRONT}- [ ] Cut me\n`);
		state.clipWriteFail = true;
		await cutItems(view, [3]);
		expect(state.groupActions).toHaveLength(0);

		state.clipWriteFail = false;
		view.selection.toggle(3);
		await cutItems(view, [3], { clearSelection: true });
		expect(state.clipText).toBe('- [ ] Cut me');
		expect(state.groupActions).toHaveLength(1);
		expect(state.groupActions[0]?.rows).toEqual([3]);
		expect(state.groupActions[0]?.message).toBe('1 item cut.');
		// Selection stays until queueGroupAction invokes onWritten after a successful write.
		expect(view.selection.size).toBe(1);
		state.groupActions[0]?.onWritten?.();
		expect(view.selection.size).toBe(0);
	});

	test('pasteAt pastes parsed items and notices Nothing to paste on empty clipboard', async () => {
		const { view, getDisk } = makeView(`${FRONT}- [ ] First\n`);
		state.clipText = '   \n---';
		await pasteAt(view, { after: 3 });
		expect(state.notices).toEqual(['Nothing to paste.']);
		expect(getDisk()).toBe(`${FRONT}- [ ] First\n`);

		state.notices.length = 0;
		state.clipText = 'Milk\nEggs';
		await pasteAt(view, { after: 3 });
		expect(getDisk()).toBe(`${FRONT}- [ ] First\n- [ ] Milk\n- [ ] Eggs\n`);
		expect(state.notices).toEqual(['2 items pasted.']);
	});

	test('openSingleMoveHeadingMenu invokes onClose both on cancel and after choosing a heading', async () => {
		const { view } = makeView(`${FRONT}## Work\n- [ ] Task\n`);
		const anchorEl = document.body.createDiv();
		let closed = 0;

		openSingleMoveHeadingMenu(view, 4, anchorEl, { onClose: () => closed++ });
		state.menus[0]?.hide();
		expect(closed).toBe(1);

		openSingleMoveHeadingMenu(view, 4, anchorEl, { onClose: () => closed++ });
		state.menus[1]?.clicks.get('Work')?.();
		state.menus[1]?.hide();
		await vi.waitFor(() => expect(closed).toBe(2));
		expect(state.groupMoves).toEqual([{ rows: [4], place: { endOf: 3 } }]);

		let movedToListLine: number | null = null;
		openSingleMoveHeadingMenu(view, 4, anchorEl, {
			includeMoveToList: true,
			onMoveToList: (line) => {
				movedToListLine = line;
			},
			onClose: () => closed++,
		});
		state.menus[2]?.clicks.get('Move to list…')?.();
		state.menus[2]?.hide();
		expect(movedToListLine).toBe(4);
		expect(closed).toBe(2);
	});

	test('copyTextBlock and cutTextBlock copy raw text, skip deletion on clipboard failure, and invoke onFinish', async () => {
		const { view } = makeView(`${FRONT}## Section\nA note line\nSecond line\n\n- [ ] Task\n`);
		expect(await copyTextBlock(view, 4)).toBe(true);
		expect(state.clipText).toBe('A note line\nSecond line');
		expect(state.notices).toContain('Text copied.');

		let finished = 0;
		state.clipWriteFail = true;
		await cutTextBlock(view, 4, { onFinish: () => finished++ });
		expect(state.groupActions).toHaveLength(0);
		expect(finished).toBe(1);

		state.clipWriteFail = false;
		await cutTextBlock(view, 4, { onFinish: () => finished++ });
		await vi.waitFor(() => expect(finished).toBe(2));
		expect(state.clipText).toBe('A note line\nSecond line');
		expect(state.groupActions).toHaveLength(1);
		expect(state.groupActions[0]?.rows).toEqual([4]);
		expect(state.groupActions[0]?.message).toBe('Text cut.');
	});

	test('duplicateOpenItem saves open card before duplicating and aborts on save failure or close', async () => {
		const { view } = makeView(`${FRONT}- [ ] Draft\n`);
		let saved = 0;
		let duplicatedLine: number | null = null;
		(view as unknown as { card: object; selected: number; save: () => Promise<void> }).card = {};
		(view as unknown as { card: object; selected: number }).selected = 3;
		(view as unknown as { save: () => Promise<void> }).save = async () => {
			saved++;
		};

		await duplicateOpenItem(view, 3, (line) => {
			duplicatedLine = line;
		});
		expect(saved).toBe(1);
		expect(duplicatedLine).toBe(3);

		duplicatedLine = null;
		(view as unknown as { save: () => Promise<void> }).save = async () => {
			throw new Error('disk full');
		};
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			await duplicateOpenItem(view, 3, (line) => {
				duplicatedLine = line;
			});
		} finally {
			errSpy.mockRestore();
		}
		expect(duplicatedLine).toBeNull();

		(view as unknown as { save: () => Promise<void> }).save = async () => {
			(view as unknown as { viewClosed: boolean }).viewClosed = true;
		};
		await duplicateOpenItem(view, 3, (line) => {
			duplicatedLine = line;
		});
		expect(duplicatedLine).toBeNull();
	});

	test('pasteAt announces heading and item counts when pasting a copied section', async () => {
		const { view, getDisk } = makeView(`${FRONT}## Existing\n- [ ] Stay\n`);
		state.clipText = '## Packing\n- [ ] Passport\n- [ ] Charger';
		await pasteAt(view, { endOf: 3 });
		expect(getDisk()).toBe(`${FRONT}## Existing\n- [ ] Stay\n\n## Packing\n- [ ] Passport\n- [ ] Charger\n`);
		expect(state.notices).toEqual(['2 items and 1 heading pasted.']);
	});
});
