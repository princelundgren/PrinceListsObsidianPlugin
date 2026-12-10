// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import { serialQueue } from '../../src/core/queue';
import { RowSelection } from '../../src/core/selection';
import type { SelectionHost } from '../../src/view/selection-host';
import { CHANGED_ELSEWHERE_NOTICE } from '../../src/view/write';

const state = vi.hoisted(() => ({
	notices: [] as string[],
	cardClosed: 0,
}));

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false, isPhone: false },
	getFrontMatterInfo: (text: string) => {
		const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
		if (!m) return { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
		return { exists: true, frontmatter: m[1] ?? '', from: 4, to: 4 + (m[1]?.length ?? 0), contentStart: m[0].length };
	},
	parseYaml: (yaml: string) => (yaml.includes('princelists: true') ? { princelists: true } : {}),
	Menu: class {},
	Modal: class {},
	Notice: class {
		constructor(msg: unknown) {
			state.notices.push(typeof msg === 'string' ? msg : 'fragment');
		}
	},
}));

vi.mock('../../src/view/card', () => ({
	closeCard: () => {
		state.cardClosed++;
	},
}));

const { copySection, cutSection, duplicateSection } = await import('../../src/view/section-clip-actions');

const FRONT = '---\nprincelists: true\n---\n';

function makeView(
	initial: string,
	clipboard: { writeText: (t: string) => Promise<void> },
	openCardLine?: number,
	onSave?: (view: SelectionHost) => Promise<void>,
) {
	let fileText = initial;
	const editing = new ListEditing(() => 3);
	editing.text = initial;
	const selection = new RowSelection(editing);
	const contentEl = document.createElement('div');
	Object.defineProperty(contentEl, 'win', {
		value: { navigator: { clipboard } },
		configurable: true,
	});
	const undoOffers: { message: string; before: string; after: string }[] = [];
	const file = { path: 'List.md', basename: 'List' };
	const enqueue = serialQueue(() => {});
	const view = {
		app: {
			vault: {
				process: async (_f: unknown, fn: (data: string) => string) => {
					fileText = fn(fileText);
					return fileText;
				},
			},
		},
		file,
		contentEl,
		viewClosed: false,
		editing,
		selection,
		card: openCardLine !== undefined ? { el: document.createElement('div') } : null,
		selected: openCardLine ?? null,
		collapsed: { expand: vi.fn() },
		get text() {
			return editing.text;
		},
		set text(value: string) {
			editing.text = value;
		},
		lines: () => splitLines(editing.text),
		parse: () => {
			const lines = splitLines(editing.text);
			return { lines, model: parseList(lines, 3) };
		},
		save: vi.fn(async () => {
			if (onSave) await onSave(view);
		}),
		render: vi.fn(),
		enqueue,
		offerGroupUndo: (message: string, before: string, after: string) => {
			undoOffers.push({ message, before, after });
		},
	} as unknown as SelectionHost;
	return { view, getFileText: () => fileText, undoOffers };
}

async function flush() {
	await new Promise((r) => setTimeout(r, 20));
}

beforeEach(() => {
	state.notices = [];
	state.cardClosed = 0;
});

describe('section clipboard and duplicate actions', () => {
	test('copySection writes raw section Markdown to clipboard', async () => {
		let written = '';
		const { view } = makeView(`${FRONT}## Packing\n- [x] Passport ^p1\n- [ ] Charger\n\n## After\n- [ ] Stay\n`, {
			writeText: async (t) => {
				written = t;
			},
		});
		expect(await copySection(view, 3)).toBe(true);
		expect(written).toBe('## Packing\n- [x] Passport ^p1\n- [ ] Charger');
		expect(state.notices).toContain('Section copied.');
	});

	test('cutSection copies first, closes open card inside section, then deletes with Undo', async () => {
		let written = '';
		const { view, getFileText, undoOffers } = makeView(
			`${FRONT}## Packing\n- [ ] Passport\n\n## Keep\n- [ ] Stay\n`,
			{
				writeText: async (t) => {
					written = t;
				},
			},
			4,
		);
		const onCut = vi.fn();
		const onFinish = vi.fn();
		await cutSection(view, 3, { onCut, onFinish });
		await flush();

		expect(written).toBe('## Packing\n- [ ] Passport');
		expect(state.cardClosed).toBe(1);
		expect(getFileText()).toBe(`${FRONT}## Keep\n- [ ] Stay\n`);
		expect(undoOffers[0]?.message).toBe('Section cut.');
		expect(onCut).toHaveBeenCalledTimes(1);
		expect(onFinish).toHaveBeenCalledTimes(1);
	});

	test('copySection, cutSection, and duplicateSection save unsaved edits in an open card first', async () => {
		const initial = `${FRONT}## Packing\n- [ ] Passport\n\n## Keep\n- [ ] Stay\n`;
		const updated = `${FRONT}## Packing\n- [ ] Passport (updated)\n\n## Keep\n- [ ] Stay\n`;
		const saveToUpdated = async (v: SelectionHost) => {
			v.editing.text = updated;
			await v.app.vault.process(v.file!, () => updated);
		};

		let copied = '';
		const copyEnv = makeView(
			initial,
			{
				writeText: async (t) => {
					copied = t;
				},
			},
			4,
			saveToUpdated,
		);
		expect(await copySection(copyEnv.view, 3)).toBe(true);
		expect(copied).toBe('## Packing\n- [ ] Passport (updated)');

		let cut = '';
		const cutEnv = makeView(
			initial,
			{
				writeText: async (t) => {
					cut = t;
				},
			},
			4,
			saveToUpdated,
		);
		await cutSection(cutEnv.view, 3);
		await flush();
		expect(cut).toBe('## Packing\n- [ ] Passport (updated)');
		expect(cutEnv.getFileText()).toBe(`${FRONT}## Keep\n- [ ] Stay\n`);

		const dupEnv = makeView(initial, { writeText: async () => {} }, 4, saveToUpdated);
		duplicateSection(dupEnv.view, 3);
		await flush();
		expect(dupEnv.getFileText()).toContain('## Packing\n- [ ] Passport (updated)\n\n## Packing\n- [ ] Passport (updated)\n');
	});

	test('cutSection aborts delete if the list changes during clipboard write', async () => {
		const initial = `${FRONT}## Packing\n- [ ] Passport\n`;
		const synced = `${FRONT}## Packing\n- [ ] Passport\n- [ ] Synced item\n`;
		let viewRef: SelectionHost | undefined;
		const { view, getFileText } = makeView(initial, {
			writeText: async () => {
				if (viewRef) viewRef.editing.text = synced;
			},
		});
		viewRef = view;
		await cutSection(view, 3);
		await flush();

		expect(getFileText()).toBe(initial);
		expect(state.notices).toContain(CHANGED_ELSEWHERE_NOTICE);
	});

	test('cutSection deletes nothing when clipboard write fails', async () => {
		const initial = `${FRONT}## Packing\n- [ ] Passport\n`;
		const { view, getFileText } = makeView(initial, {
			writeText: async () => {
				throw new Error('denied');
			},
		});
		await cutSection(view, 3);
		await flush();

		expect(getFileText()).toBe(initial);
		expect(state.notices).toContain("Couldn't copy to the clipboard.");
	});

	test('duplicateSection duplicates section below itself unticked with Undo', async () => {
		const initial = `${FRONT}## Packing ^h1\n- [x] Passport 🆔 p1 ^i1\n`;
		const { view, getFileText, undoOffers } = makeView(initial, { writeText: async () => {} });
		const onDuplicated = vi.fn();
		duplicateSection(view, 3, { onDuplicated });
		await flush();

		expect(getFileText()).toBe(`${FRONT}## Packing ^h1\n- [x] Passport 🆔 p1 ^i1\n\n## Packing\n- [ ] Passport\n`);
		expect(undoOffers[0]?.message).toBe('Section duplicated.');
		expect(onDuplicated).toHaveBeenCalledWith(6);
	});
});
