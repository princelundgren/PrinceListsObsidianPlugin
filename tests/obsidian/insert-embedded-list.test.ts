import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, Editor, TFile } from 'obsidian';

const { notices, openedModals } = vi.hoisted(() => ({
	notices: [] as string[],
	openedModals: [] as { items: unknown[]; pick: (item: unknown) => void; textOf: (item: unknown) => string }[],
}));

vi.mock('obsidian', () => ({
	Notice: class {
		constructor(message: string) {
			notices.push(message);
		}
	},
	FuzzySuggestModal: class<T> {
		setPlaceholder() {}
		getItems(): T[] {
			return [];
		}
		getItemText(_item: T): string {
			return '';
		}
		onChooseItem(_item: T) {}
		open() {
			openedModals.push({
				items: this.getItems(),
				pick: (item) => this.onChooseItem(item as T),
				textOf: (item) => this.getItemText(item as T),
			});
		}
	},
}));

const { openInsertEmbeddedList } = await import('../../src/obsidian/insert-embedded-list');

beforeEach(() => {
	notices.length = 0;
	openedModals.length = 0;
});

function makeFile(path: string, basename: string, parentPath = ''): TFile {
	return { path, basename, parent: { path: parentPath } } as unknown as TFile;
}

describe('openInsertEmbeddedList', () => {
	test('shows a notice when the vault has no other PrinceLists notes', () => {
		const self = makeFile('Current.md', 'Current');
		const note = makeFile('Note.md', 'Note');
		const app = {
			vault: { getMarkdownFiles: () => [self, note] },
			metadataCache: {
				getFileCache: (file: TFile) => (file === self ? { frontmatter: { princelists: true } } : { frontmatter: {} }),
				fileToLinktext: () => '',
			},
		} as unknown as App;
		const editor = { getCursor: () => ({ ch: 0 }), replaceSelection: vi.fn() } as unknown as Editor;

		openInsertEmbeddedList(app, editor, 'Current.md');

		expect(notices).toEqual(['No lists to insert.']);
		expect(openedModals).toHaveLength(0);
	});

	test('lists only PrinceLists notes other than the current note, disambiguates duplicates, and inserts a block', () => {
		const groceriesWork = makeFile('Work/Groceries.md', 'Groceries', 'Work');
		const groceriesHome = makeFile('Home/Groceries.md', 'Groceries', 'Home');
		const tasks = makeFile('Tasks.md', 'Tasks');
		const regular = makeFile('Daily.md', 'Daily');
		const app = {
			vault: { getMarkdownFiles: () => [tasks, groceriesWork, regular, groceriesHome] },
			metadataCache: {
				getFileCache: (file: TFile) =>
					file === regular ? { frontmatter: {} } : { frontmatter: { princelists: true } },
				fileToLinktext: (file: TFile) => (file === groceriesWork ? 'Work/Groceries' : file.basename),
			},
		} as unknown as App;
		const replaceSelection = vi.fn();
		const editor = { getCursor: () => ({ ch: 5 }), replaceSelection } as unknown as Editor;

		openInsertEmbeddedList(app, editor, 'Daily.md');

		expect(openedModals).toHaveLength(1);
		const modal = openedModals[0]!;
		expect(modal.items).toHaveLength(3);
		expect(modal.textOf(groceriesWork)).toBe('Groceries (Work)');
		expect(modal.textOf(tasks)).toBe('Tasks');

		modal.pick(groceriesWork);
		expect(replaceSelection).toHaveBeenCalledWith('\n```princelists\n[[Work/Groceries]]\n```\n');
	});
});
