// @vitest-environment jsdom
import './../view/obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import { serialQueue } from '../../src/core/queue';
import { RowSelection } from '../../src/core/selection';
import type { SelectionHost } from '../../src/view/selection-host';

const state = vi.hoisted(() => ({
	modals: [] as {
		placeholder: string;
		items: unknown[];
		pick: (index: number) => void;
		cancel: () => void;
	}[],
	notices: [] as string[],
	undoCallbacks: [] as (() => void)[],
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
	MarkdownView: class {},
	Notice: class {
		constructor(msg: unknown) {
			state.notices.push(typeof msg === 'string' ? msg : 'fragment');
		}
	},
	FuzzySuggestModal: class {
		placeholder = '';
		setPlaceholder(p: string) {
			this.placeholder = p;
		}
		getItems(): unknown[] {
			return [];
		}
		selectSuggestion(value: { item: unknown }, _evt: unknown): void {
			this.close();
			this.onChooseItem(value.item);
		}
		onChooseItem(_item: unknown): void {}
		onClose(): void {}
		close(): void {
			this.onClose();
		}
		open(): void {
			state.modals.push({
				placeholder: this.placeholder,
				items: this.getItems(),
				pick: (index: number) => {
					const item = this.getItems()[index];
					this.selectSuggestion({ item }, {});
				},
				cancel: () => this.close(),
			});
		}
	},
}));

vi.mock('../../src/view/delete', () => ({
	showUndoNotice: (message: string, onUndo: () => void) => {
		state.notices.push(message);
		state.undoCallbacks.push(onUndo);
	},
}));

vi.mock('../../src/view/card', () => ({
	closeCard: () => {
		state.cardClosed++;
	},
}));

vi.mock('../../src/view/select', () => ({
	clearSelection: (view: { selection: RowSelection }) => view.selection.clear(),
}));

const { openMoveSectionToList } = await import('../../src/obsidian/move-section-to-list');

const FRONT = '---\nprincelists: true\n---\n';

function makeEnv(srcText: string, destText: string, options: { refuseSrcWrite?: boolean; openCardLine?: number } = {}) {
	const files = new Map<string, string>([
		['Source.md', srcText],
		['Dest.md', destText],
	]);
	const srcFile = { path: 'Source.md', basename: 'Source', parent: { path: '/' } };
	const destFile = { path: 'Dest.md', basename: 'Dest', parent: { path: '/' } };
	const editing = new ListEditing(() => 3);
	editing.text = srcText;
	const selection = new RowSelection(editing);
	const writtenPaths: string[] = [];
	const app = {
		vault: {
			getMarkdownFiles: () => [srcFile, destFile],
			read: async (f: { path: string }) => files.get(f.path) ?? '',
			process: async (f: { path: string }, fn: (data: string) => string) => {
				if (options.refuseSrcWrite && f.path === srcFile.path) {
					return files.get(f.path) ?? '';
				}
				const next = fn(files.get(f.path) ?? '');
				files.set(f.path, next);
				return next;
			},
		},
		metadataCache: {
			getFileCache: () => ({ frontmatter: { princelists: true } }),
		},
		workspace: {
			getLeavesOfType: () => [],
		},
	};
	const enqueue = serialQueue(() => {});
	const contentEl = document.createElement('div');
	const view = {
		app,
		file: srcFile,
		contentEl,
		viewClosed: false,
		editing,
		selection,
		openModals: 0,
		activeModals: new Set(),
		card: options.openCardLine !== undefined ? { el: document.createElement('div') } : null,
		selected: options.openCardLine ?? null,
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
		save: vi.fn(async () => {}),
		render: vi.fn(),
		enqueue,
		onFileWritten: (path: string) => writtenPaths.push(path),
		offerGroupUndo: vi.fn(),
	} as unknown as SelectionHost;
	return { view, files, srcFile, destFile, writtenPaths };
}

async function flush() {
	await new Promise((r) => setTimeout(r, 20));
}

beforeEach(() => {
	state.modals = [];
	state.notices = [];
	state.undoCallbacks = [];
	state.cardClosed = 0;
});

describe('openMoveSectionToList', () => {
	test('moves a section to another list in one step and supports guarded two-file Undo', async () => {
		const src = `${FRONT}## Keep\n- [ ] Stay\n\n## Packing\nNote\n\n- [x] Passport ^p1\n- [ ] Charger\n`;
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n`;
		const { view, files, writtenPaths } = makeEnv(src, dest);
		const onFinish = vi.fn();

		openMoveSectionToList(view, 6, { onFinish });
		expect(state.modals.length).toBe(1);
		expect(state.modals[0]?.placeholder).toBe('Move section to list…');
		expect(view.openModals).toBe(1);

		state.modals[0]?.pick(0);
		await flush();

		expect(view.openModals).toBe(0);
		expect(onFinish).toHaveBeenCalledTimes(1);
		expect(files.get('Dest.md')).toBe(`${FRONT}## Inbox\n- [ ] Existing\n\n## Packing\nNote\n\n- [x] Passport ^p1\n- [ ] Charger\n`);
		expect(files.get('Source.md')).toBe(`${FRONT}## Keep\n- [ ] Stay\n\n`);
		expect(writtenPaths).toEqual(['Source.md', 'Dest.md']);
		expect(state.notices).toContain('Section moved to Dest.');
		expect(state.undoCallbacks.length).toBe(1);

		// Two-file Undo restores both files cleanly.
		state.undoCallbacks[0]?.();
		await flush();
		expect(files.get('Source.md')).toBe(src);
		expect(files.get('Dest.md')).toBe(dest);
	});

	test('refuses two-file Undo when destination changed after the move', async () => {
		const src = `${FRONT}## Packing\n- [ ] Passport\n`;
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n`;
		const { view, files } = makeEnv(src, dest);

		openMoveSectionToList(view, 3);
		state.modals[0]?.pick(0);
		await flush();

		const srcAfter = files.get('Source.md')!;
		const destModified = `${files.get('Dest.md')!}- [ ] Outside edit\n`;
		files.set('Dest.md', destModified);

		state.undoCallbacks[0]?.();
		await flush();

		expect(files.get('Source.md')).toBe(srcAfter);
		expect(files.get('Dest.md')).toBe(destModified);
		expect(state.notices).toContain("A list changed since that move, so it can't be undone.");
	});

	test('rolls back destination write when source delete is refused', async () => {
		const src = `${FRONT}## Packing\n- [ ] Passport\n`;
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n`;
		const { view, files } = makeEnv(src, dest, { refuseSrcWrite: true });

		openMoveSectionToList(view, 3);
		state.modals[0]?.pick(0);
		await flush();

		expect(files.get('Dest.md')).toBe(dest);
		expect(files.get('Source.md')).toBe(src);
		expect(state.undoCallbacks.length).toBe(0);
	});

	test('closes an open card inside the moved section before deleting from source', async () => {
		const src = `${FRONT}## Packing\n- [ ] Passport\n- [ ] Charger\n`;
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n`;
		const { view } = makeEnv(src, dest, { openCardLine: 4 });

		openMoveSectionToList(view, 3);
		state.modals[0]?.pick(0);
		await flush();

		expect(state.cardClosed).toBe(1);
	});

	test('canceling the list picker leaves files untouched and calls onFinish', async () => {
		const src = `${FRONT}## Packing\n- [ ] Passport\n`;
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n`;
		const { view, files } = makeEnv(src, dest);
		const onFinish = vi.fn();

		openMoveSectionToList(view, 3, { onFinish });
		state.modals[0]?.cancel();
		await flush();

		expect(view.openModals).toBe(0);
		expect(onFinish).toHaveBeenCalledTimes(1);
		expect(files.get('Source.md')).toBe(src);
		expect(files.get('Dest.md')).toBe(dest);
	});
});
