// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import { isDoneStatus, parseItemLine } from '../../src/core/item-line';
import { splitLines } from '../../src/core/lines';
import { RowSelection } from '../../src/core/selection';
import type { SelectionHost } from '../../src/view/selection-host';

const state = vi.hoisted(() => ({
	isMobile: false,
	closeCard: vi.fn(),
	undoNotices: [] as { message: string; before: string; after: string }[],
}));

vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Keymap: {
		isModifier: (evt: MouseEvent, mod: string) =>
			mod === 'Mod' ? evt.metaKey || evt.ctrlKey : mod === 'Shift' ? evt.shiftKey : false,
	},
	Modal: class {},
	Notice: class {},
	Platform: {
		get isDesktop() {
			return !state.isMobile;
		},
		get isMobile() {
			return state.isMobile;
		},
	},
	getFrontMatterInfo: (text: string) => {
		const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
		if (!m) return { exists: false, from: 0, to: 0, contentStart: 0, frontmatter: '' };
		return { exists: true, from: 4, to: 4 + (m[1]?.length ?? 0), contentStart: m[0].length, frontmatter: m[1] ?? '' };
	},
}));

vi.mock('../../src/obsidian/marker', async (importOriginal) => ({
	...(await importOriginal<object>()),
	isListText: () => true,
}));
vi.mock('../../src/view/add-button', () => ({ addItem: vi.fn(), newItem: vi.fn() }));
vi.mock('../../src/view/card', () => ({ CARD_CLASS: 'princelists-card', closeCard: state.closeCard }));

const { drawSelection, onSelectClick } = await import('../../src/view/select');

function makeHost(initialText: string, hideTicked = false) {
	const containerEl = document.body.createDiv({ cls: 'princelists-view' });
	const contentEl = containerEl.createDiv({ cls: 'princelists-content' });
	const listScrollEl = contentEl.createDiv({ cls: 'princelists-scroll', attr: { tabindex: -1 } });
	const ul = listScrollEl.createEl('ul', { cls: 'princelists-items' });
	const editing = new ListEditing(() => 3);
	const selection = new RowSelection(editing);
	editing.text = initialText;

	let disk = initialText;
	let queue = Promise.resolve();
	let card: { el: HTMLElement } | null = null;

	const redraw = () => {
		ul.empty();
		splitLines(editing.text).forEach((line, index) => {
			if (index < 3 || line.text === '') return;
			if (line.text.startsWith('## ')) {
				ul.createEl('h2', { cls: 'princelists-heading', attr: { 'data-princelists-line': index } });
				return;
			}
			const parts = parseItemLine(line.text);
			if (!parts) return;
			const done = isDoneStatus(parts.status);
			if (hideTicked && done) return;
			const li = ul.createEl('li', { cls: 'princelists-item', attr: { 'data-princelists-line': index } });
			li.createSpan({ cls: 'princelists-tick-zone' });
			li.createEl('input', { cls: 'princelists-checkbox', type: 'checkbox' }).checked = done;
		});
		drawSelection(host);
	};

	const host = {
		app: {
			vault: {
				process: async (_file: unknown, fn: (data: string) => string) => (disk = fn(disk)),
				read: async () => disk,
			},
		},
		containerEl,
		contentEl,
		selectionRowsEl: listScrollEl,
		selectionFocusEl: listScrollEl,
		editing,
		selection,
		selecting: false,
		collapsed: { has: () => false, open: () => {} },
		file: { path: 'List.md', parent: null },
		viewClosed: false,
		outsideChanges: 0,
		get text() {
			return editing.text;
		},
		get card() {
			return card;
		},
		save: async () => {},
		rereadText: (text: string) => {
			editing.text = text;
		},
		enqueue: (work: () => Promise<void>) => (queue = queue.then(work)),
		render: redraw,
		onSelectionChange: vi.fn(),
		offerGroupUndo: (message: string, before: string, after: string) => state.undoNotices.push({ message, before, after }),
		addItemAt: vi.fn(),
		addHeadingAt: vi.fn(),
		openNewTextAt: vi.fn(),
	} as unknown as SelectionHost;

	redraw();
	return {
		host,
		flush: () => queue,
		boxAt: (line: number) => ul.querySelector<HTMLInputElement>(`li[data-princelists-line="${line}"] .princelists-checkbox`)!,
		zoneAt: (line: number) => ul.querySelector<HTMLElement>(`li[data-princelists-line="${line}"] .princelists-tick-zone`)!,
		setCard: (next: { el: HTMLElement } | null) => {
			card = next;
		},
	};
}

const click = (init: MouseEventInit = {}) => new MouseEvent('click', { bubbles: true, cancelable: true, ...init });

function selectRows(host: SelectionHost, lines: number[]): void {
	host.selection.selectAll(lines);
	host.selecting = true;
	drawSelection(host);
}

const LIST = '---\nprincelists: true\n---\n- [ ] Milk\n- [x] Bread\n## Later\n- [ ] Eggs\n- [ ] Butter\n';

describe('clicking or tapping a selected row checkbox while selecting (#377)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		state.isMobile = false;
		state.undoNotices.length = 0;
	});

	afterEach(() => {
		document.body.empty();
	});

	test('desktop: clicking an unticked checkbox on a selected row ticks every unticked selected item, skips headings, offers Undo, and keeps the selection', async () => {
		const { host, flush, boxAt } = makeHost(LIST);
		selectRows(host, [3, 4, 5, 6]);

		const box = boxAt(3);
		const evt = click();
		expect(onSelectClick(host, evt, box)).toBe(true);
		expect(evt.defaultPrevented).toBe(true);
		await flush();

		const lines = splitLines(host.text);
		expect(lines[3]!.text).toMatch(/^- \[x\] Milk/);
		expect(lines[4]!.text).toBe('- [x] Bread');
		expect(lines[5]!.text).toBe('## Later');
		expect(lines[6]!.text).toMatch(/^- \[x\] Eggs/);
		expect(lines[7]!.text).toBe('- [ ] Butter');
		expect(host.selecting).toBe(true);
		expect(host.selection.lines()).toEqual([3, 4, 5, 6]);
		expect(state.undoNotices).toHaveLength(1);
		expect(state.undoNotices[0]!.message).toBe('2 items ticked.');
	});

	test('desktop: clicking a ticked checkbox on a selected row unticks every ticked selected item, leaving unticked items alone', async () => {
		const { host, flush, boxAt } = makeHost(LIST);
		selectRows(host, [3, 4, 6]);

		const box = boxAt(4);
		const evt = click();
		expect(onSelectClick(host, evt, box)).toBe(true);
		expect(evt.defaultPrevented).toBe(true);
		await flush();

		const lines = splitLines(host.text);
		expect(lines[3]!.text).toBe('- [ ] Milk');
		expect(lines[4]!.text).toBe('- [ ] Bread');
		expect(lines[6]!.text).toBe('- [ ] Eggs');
		expect(host.selecting).toBe(true);
		expect(host.selection.lines()).toEqual([3, 4, 6]);
		expect(state.undoNotices).toHaveLength(1);
		expect(state.undoNotices[0]!.message).toBe('1 item unticked.');
	});

	test('desktop: clicking the tick zone beside a selected row checkbox ticks the selection', async () => {
		const { host, flush, zoneAt } = makeHost(LIST);
		selectRows(host, [3, 6]);

		const zone = zoneAt(6);
		const evt = click();
		expect(onSelectClick(host, evt, zone)).toBe(true);
		expect(evt.defaultPrevented).toBe(true);
		await flush();

		expect(splitLines(host.text)[3]!.text).toMatch(/^- \[x\] Milk/);
		expect(splitLines(host.text)[6]!.text).toMatch(/^- \[x\] Eggs/);
		expect(state.undoNotices[0]!.message).toBe('2 items ticked.');
	});

	test('mobile: tapping a selected row checkbox ticks or unticks the selection instead of deselecting it', async () => {
		state.isMobile = true;
		const { host, flush, boxAt } = makeHost(LIST);
		selectRows(host, [3, 6]);

		const box = boxAt(3);
		const evt = click();
		expect(onSelectClick(host, evt, box)).toBe(true);
		expect(evt.defaultPrevented).toBe(true);
		await flush();

		expect(splitLines(host.text)[3]!.text).toMatch(/^- \[x\] Milk/);
		expect(splitLines(host.text)[6]!.text).toMatch(/^- \[x\] Eggs/);
		expect(host.selection.lines()).toEqual([3, 6]);
		expect(state.undoNotices[0]!.message).toBe('2 items ticked.');

		expect(onSelectClick(host, click(), boxAt(6))).toBe(true);
		await flush();

		expect(splitLines(host.text)[3]!.text).toBe('- [ ] Milk');
		expect(splitLines(host.text)[6]!.text).toBe('- [ ] Eggs');
		expect(host.selection.lines()).toEqual([3, 6]);
		expect(state.undoNotices[1]!.message).toBe('2 items unticked.');
	});

	test('mobile: tapping an unselected row checkbox still selects that row without ticking', async () => {
		state.isMobile = true;
		const { host, flush, boxAt } = makeHost(LIST);
		selectRows(host, [3]);

		const evt = click();
		expect(onSelectClick(host, evt, boxAt(6))).toBe(true);
		expect(evt.defaultPrevented).toBe(true);
		await flush();

		expect(host.selection.lines()).toEqual([3, 6]);
		expect(splitLines(host.text)[3]!.text).toBe('- [ ] Milk');
		expect(splitLines(host.text)[6]!.text).toBe('- [ ] Eggs');
		expect(state.undoNotices).toHaveLength(0);
	});

	test('desktop: plain-clicking an unselected row checkbox ends selecting and leaves the single tick to the caller', () => {
		const { host, boxAt } = makeHost(LIST);
		selectRows(host, [3]);

		expect(onSelectClick(host, click(), boxAt(6))).toBe(false);
		expect(host.selecting).toBe(false);
		expect(host.selection.lines()).toEqual([]);
	});

	test('desktop: Cmd+click and Shift+click on a selected row checkbox still change the selection instead of ticking', async () => {
		const { host, flush, boxAt } = makeHost(LIST);
		selectRows(host, [3, 6]);

		expect(onSelectClick(host, click({ metaKey: true }), boxAt(3))).toBe(true);
		await flush();

		expect(host.selection.lines()).toEqual([6]);
		expect(splitLines(host.text)[3]!.text).toBe('- [ ] Milk');
		expect(state.undoNotices).toHaveLength(0);

		host.selection.clear();
		host.selection.toggle(6);
		host.selection.toggle(3);
		host.selecting = true;
		drawSelection(host);

		expect(onSelectClick(host, click({ shiftKey: true }), boxAt(6))).toBe(true);
		await flush();

		expect(host.selection.lines()).toEqual([3, 4, 5, 6]);
		expect(splitLines(host.text)[6]!.text).toBe('- [ ] Eggs');
		expect(state.undoNotices).toHaveLength(0);
	});

	test('skips items that cannot repeat and names how many were skipped in the Undo message', async () => {
		const text = '---\nprincelists: true\n---\n- [ ] Milk\n- [ ] Rent 🔁 every blarg ⏳ 2026-12-10\n';
		const { host, flush, boxAt } = makeHost(text);
		selectRows(host, [3, 4]);

		expect(onSelectClick(host, click(), boxAt(3))).toBe(true);
		await flush();

		expect(splitLines(host.text)[3]!.text).toMatch(/^- \[x\] Milk/);
		expect(splitLines(host.text)[4]!.text).toBe('- [ ] Rent 🔁 every blarg ⏳ 2026-12-10');
		expect(state.undoNotices).toHaveLength(1);
		expect(state.undoNotices[0]!.message).toBe("1 item ticked. 1 item that can't repeat skipped.");
	});

	test('rows hidden immediately after ticking leave the selection, ending selecting when none remain', async () => {
		const { host, flush, boxAt } = makeHost(LIST, true);
		selectRows(host, [3, 6]);

		expect(onSelectClick(host, click(), boxAt(3))).toBe(true);
		await flush();

		expect(host.selection.lines()).toEqual([]);
		expect(host.selecting).toBe(false);
	});

	test('with a card open while selecting, clicking a selected row checkbox only closes the card', async () => {
		const { host, flush, boxAt, setCard } = makeHost(LIST);
		selectRows(host, [3, 6]);
		setCard({ el: document.createElement('li') });

		expect(onSelectClick(host, click(), boxAt(3))).toBe(true);
		expect(state.closeCard).toHaveBeenCalledWith(host, { animate: false });
		await flush();

		expect(splitLines(host.text)[3]!.text).toBe('- [ ] Milk');
		expect(state.undoNotices).toHaveLength(0);
	});
});
