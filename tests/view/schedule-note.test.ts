// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import type { Menu, TFile, ViewStateResult, WorkspaceLeaf } from 'obsidian';
import { VIEW_TYPE_MARKDOWN } from '../../src/constants';
import type { ArchiveDelay } from '../../src/obsidian/archive-delay';
import type { OverdueLook } from '../../src/obsidian/overdue-look';
import './obsidian-dom';

const openAsMarkdownMock = vi.fn().mockResolvedValue(undefined);

vi.mock('../../src/obsidian/switch', () => ({
	openAsList: vi.fn(),
	openAsMarkdown: openAsMarkdownMock,
}));

vi.mock('obsidian', () => {
	class ItemView {
		contentEl = document.body.createDiv();
		containerEl = document.body.createDiv();
		app: unknown = { scope: {} };
		constructor(public leaf: unknown) {}
		removeChild(): void {}
		register(): void {}
		registerEvent(): void {}
		registerDomEvent(el: HTMLElement, type: string, cb: EventListener): void {
			el.addEventListener(type, cb);
		}
		onOpen(): Promise<void> {
			return Promise.resolve();
		}
		onClose(): Promise<void> {
			return Promise.resolve();
		}
		onPaneMenu(): void {}
	}
	class FileView extends ItemView {
		allowNoFile = false;
		navigation = true;
		file: TFile | null = null;
		setState(): Promise<void> {
			return Promise.resolve();
		}
		onLoadFile(file: TFile): Promise<void> {
			this.file = file;
			return Promise.resolve();
		}
		onUnloadFile(): Promise<void> {
			this.file = null;
			return Promise.resolve();
		}
		onRename(): Promise<void> {
			return Promise.resolve();
		}
	}
	return {
		AbstractInputSuggest: class {},
		Component: class {},
		FileView,
		FuzzySuggestModal: class {},
		ItemView,
		MarkdownRenderChild: class {},
		Modal: class {},
		Platform: { isMobile: false, isPhone: false },
		Scope: class {
			register(): void {}
		},
		TextFileView: class {},
		debounce: (fn: (...args: unknown[]) => void) => Object.assign(fn, { cancel: () => undefined }),
		getFrontMatterInfo: (text: string) => {
			const match = /^---(\r\n|\n|\r)([\s\S]*?)(\r\n|\n|\r)---(?:\r\n|\n|\r|$)/.exec(text);
			if (!match) return { exists: false, from: 0, to: 0, contentStart: 0, frontmatter: '' };
			const from = 3 + (match[1]?.length ?? 0);
			const frontmatter = match[2] ?? '';
			return { exists: true, from, to: from + frontmatter.length, contentStart: match[0].length, frontmatter };
		},
		getLanguage: () => 'en',
		parseFrontMatterTags: () => null,
		parseYaml: (yaml: string) => {
			const out: Record<string, unknown> = {};
			for (const line of yaml.split(/\r?\n/)) {
				const idx = line.indexOf(':');
				if (idx === -1) continue;
				const key = line.slice(0, idx).trim();
				const raw = line.slice(idx + 1).trim();
				out[key] = raw === 'true' ? true : raw === 'false' ? false : raw;
			}
			return out;
		},
		prepareSimpleSearch: (word: string) => (text: string) => (text.toLowerCase().includes(word.toLowerCase()) ? { score: 0, matches: [[0, word.length]] } : null),
		setIcon: () => undefined,
		setTooltip: (el: HTMLElement, text: string) => el.setAttribute('aria-label', text),
	};
});

const { OPEN_AS_MARKDOWN_CLASS } = await import('../../src/view/render-list');
const { ScheduleView } = await import('../../src/view/schedule-view');

afterEach(() => {
	openAsMarkdownMock.mockClear();
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

function makeView(fileText = '---\nprincelists: schedule\n---\n') {
	const setViewState = vi.fn().mockResolvedValue(undefined);
	const leaf = { setViewState } as unknown as WorkspaceLeaf;
	const cacheListeners: Array<(file: TFile, data: string, cache: unknown) => void> = [];
	const archiveDelay = { ms: 24 * 60 * 60 * 1000, onChange: () => ({}) } as unknown as ArchiveDelay;
	const overdueLook = {
		style: {
			label: 'date' as const,
			overdueColor: 'red' as const,
			todayColor: 'blue' as const,
			upcomingColor: 'none' as const,
			starColor: 'yellow' as const,
			tagColor: 'none' as const,
			defaultReminderTime: '09:00',
			animateCards: false,
		},
		onChange: () => ({}),
	} as unknown as OverdueLook;
	const view = new ScheduleView(leaf, archiveDelay, overdueLook, () => 'always', {
		byList: () => true,
		setByList: () => undefined,
	});
	view.app = {
		scope: {},
		vault: {
			cachedRead: vi.fn().mockResolvedValue(fileText),
			getMarkdownFiles: () => [],
			on: () => ({}),
		},
		metadataCache: {
			getFileCache: () => null,
			on: (event: string, cb: (file: TFile, data: string, cache: unknown) => void) => {
				if (event === 'changed') cacheListeners.push(cb);
				return {};
			},
		},
		workspace: {
			on: () => ({}),
		},
	} as unknown as typeof view.app;
	return { view, leaf, setViewState, cacheListeners };
}

test('ScheduleView uses file basename as heading/display text, enables navigation, and updates on rename and unload', async () => {
	const { view } = makeView();
	expect(view.allowNoFile).toBe(true);
	expect(view.navigation).toBe(false);
	expect(view.getDisplayText()).toBe('Schedule');

	const file = { path: 'Planning/My Week.md', basename: 'My Week' } as TFile;
	await view.onLoadFile(file);
	expect(view.navigation).toBe(true);
	expect(view.getDisplayText()).toBe('My Week');
	expect(view.contentEl.querySelector('.princelists-schedule-title')?.textContent).toBe('My Week');

	const result: ViewStateResult = { history: true };
	await view.setState({ file: file.path }, result);
	expect(result.history).toBe(false);

	const renamed = { path: 'Planning/Agenda.md', basename: 'Agenda' } as TFile;
	view.file = renamed;
	await view.onRename(renamed);
	expect(view.getDisplayText()).toBe('Agenda');
	expect(view.contentEl.querySelector('.princelists-schedule-title')?.textContent).toBe('Agenda');

	await view.onUnloadFile(renamed);
	expect(view.navigation).toBe(false);
	expect(view.getDisplayText()).toBe('Schedule');
	expect(view.contentEl.querySelector('.princelists-schedule-title')?.textContent).toBe('Schedule');
});

test('ScheduleView shows fallback with Open as Markdown button when loaded without the schedule marker', async () => {
	const { view } = makeView('---\ntags: [work]\n---\nPlain note');
	await view.onOpen();
	const file = { path: 'Notes/Plain.md', basename: 'Plain' } as TFile;
	await view.onLoadFile(file);

	expect(view.notASchedule).toBe(true);
	expect(view.contentEl.textContent).toContain("This note isn't a Schedule");
	const button = view.contentEl.querySelector<HTMLButtonElement>(`.${OPEN_AS_MARKDOWN_CLASS}`);
	expect(button).not.toBeNull();
	button?.click();
	expect(openAsMarkdownMock).toHaveBeenCalledWith(view.leaf, file);
});

test('ScheduleView switches to Markdown when the schedule marker is removed while open', async () => {
	const { view, setViewState, cacheListeners } = makeView();
	await view.onOpen();
	const file = { path: 'Schedule.md', basename: 'Schedule' } as TFile;
	await view.onLoadFile(file);
	expect(view.notASchedule).toBe(false);

	for (const cb of cacheListeners) cb(file, '---\ntags: []\n---\n', {});
	expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_MARKDOWN, state: { file: 'Schedule.md' } });
});

test('ScheduleView onPaneMenu includes Open as Markdown only when backed by a file', async () => {
	const { view } = makeView();
	const titlesFor = () => {
		const titles: string[] = [];
		const menu = {
			addItem: (fn: (item: { setTitle: (t: string) => unknown; setIcon: () => unknown; setChecked: () => unknown; onClick: () => unknown }) => void) => {
				const item = {
					setTitle: (t: string) => {
						titles.push(t);
						return item;
					},
					setIcon: () => item,
					setChecked: () => item,
					onClick: () => item,
				};
				fn(item);
			},
		} as unknown as Menu;
		view.onPaneMenu(menu, 'more-options');
		return titles;
	};

	expect(titlesFor()).not.toContain('Open as Markdown');

	const file = { path: 'Schedule.md', basename: 'Schedule' } as TFile;
	await view.onLoadFile(file);
	expect(titlesFor()).toContain('Open as Markdown');
});

test('ScheduleView restores Schedule UI when unloading a not-a-schedule file or when its marker returns', async () => {
	const { view, cacheListeners } = makeView('---\ntags: []\n---\nPlain');
	await view.onOpen();
	const file = { path: 'Plain.md', basename: 'Plain' } as TFile;
	await view.onLoadFile(file);
	expect(view.notASchedule).toBe(true);
	expect(view.contentEl.querySelector<HTMLButtonElement>('.princelists-group-button')?.hidden).toBe(true);
	expect(view.contentEl.querySelector<HTMLButtonElement>('.princelists-find-button')?.hidden).toBe(true);

	// Restoring the marker while open recovers immediately.
	for (const cb of cacheListeners) cb(file, '---\nprincelists: schedule\n---\n', {});
	expect(view.notASchedule).toBe(false);
	expect(view.contentEl.querySelector<HTMLButtonElement>('.princelists-group-button')?.hidden).toBe(false);
	expect(view.contentEl.querySelector(`.${OPEN_AS_MARKDOWN_CLASS}`)).toBeNull();

	// Unloading while in the fallback state also restores controls and clears the fallback button.
	await view.onLoadFile(file);
	expect(view.notASchedule).toBe(true);
	await view.onUnloadFile(file);
	expect(view.notASchedule).toBe(false);
	expect(view.contentEl.querySelector<HTMLButtonElement>('.princelists-group-button')?.hidden).toBe(false);
	expect(view.contentEl.querySelector<HTMLButtonElement>('.princelists-find-button')?.hidden).toBe(false);
	expect(view.contentEl.querySelector(`.${OPEN_AS_MARKDOWN_CLASS}`)).toBeNull();
});
