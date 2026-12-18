import { describe, expect, test, vi } from 'vitest';
import type { App, Plugin, TFile, TFolder, Workspace, WorkspaceLeaf } from 'obsidian';
import { VIEW_TYPE_LIST, VIEW_TYPE_MARKDOWN, VIEW_TYPE_SCHEDULE } from '../../src/constants';

class FakeMarkdownView {
	constructor(
		public leaf: WorkspaceLeaf,
		public file: TFile,
		public data: string,
	) {}
	getViewData(): string {
		return this.data;
	}
}

vi.mock('obsidian', () => ({
	Component: class {},
	MarkdownView: FakeMarkdownView,
	Notice: class {},
	getFrontMatterInfo: (text: string) => {
		const match = /^---(\r\n|\n|\r)([\s\S]*?)(\r\n|\n|\r)---(?:\r\n|\n|\r|$)/.exec(text);
		if (!match) return { exists: false, from: 0, to: 0, contentStart: 0, frontmatter: '' };
		const from = 3 + (match[1]?.length ?? 0);
		const frontmatter = match[2] ?? '';
		return { exists: true, from, to: from + frontmatter.length, contentStart: match[0].length, frontmatter };
	},
	normalizePath: (path: string) => path.replace(/^\/+/, '').replace(/\/+/g, '/'),
	parseFrontMatterTags: () => null,
	parseYaml: (yaml: string) => {
		const out: Record<string, unknown> = {};
		for (const line of yaml.split(/\r?\n/)) {
			const idx = line.indexOf(':');
			if (idx === -1) continue;
			const key = line.slice(0, idx).trim();
			const raw = line.slice(idx + 1).trim();
			if (raw === 'true') out[key] = true;
			else if (raw === 'false') out[key] = false;
			else out[key] = raw;
		}
		return out;
	},
}));

const { isScheduleText } = await import('../../src/obsidian/marker');
const { addScheduleTab, createScheduleNote, openNewScheduleNote, openSchedule } = await import('../../src/obsidian/open-schedule');
const { openAsMarkdown, openAsSchedule, registerAutoSwitch } = await import('../../src/obsidian/switch');
const { canTurnIntoList } = await import('../../src/obsidian/turn-into-list');

describe('isScheduleText and canTurnIntoList', () => {
	test('isScheduleText matches leading princelists: schedule frontmatter only', () => {
		expect(isScheduleText('---\nprincelists: schedule\n---\n')).toBe(true);
		expect(isScheduleText('---\nprincelists: Schedule\n---\n')).toBe(true);
		expect(isScheduleText('---\nprincelists: true\n---\n')).toBe(false);
		expect(isScheduleText('No frontmatter\n---\nprincelists: schedule\n---\n')).toBe(false);
	});

	test('canTurnIntoList rejects Schedule notes', () => {
		const scheduleFile = { extension: 'md', parent: {} } as unknown as TFile;
		const plainFile = { extension: 'md', parent: {} } as unknown as TFile;
		const app = {
			metadataCache: {
				getFileCache: (file: TFile) => (file === scheduleFile ? { frontmatter: { princelists: 'schedule' } } : { frontmatter: {} }),
			},
		} as unknown as App;
		expect(canTurnIntoList(app, scheduleFile)).toBe(false);
		expect(canTurnIntoList(app, plainFile)).toBe(true);
	});
});

describe('openSchedule and addScheduleTab', () => {
	function makeLeaf(file?: string): WorkspaceLeaf {
		return {
			getViewState: () => ({ type: VIEW_TYPE_SCHEDULE, state: file ? { file } : {} }),
		} as unknown as WorkspaceLeaf;
	}

	test('openSchedule ignores file-backed Schedule leaves and opens a new right-sidebar leaf', async () => {
		const noteLeaf = makeLeaf('Schedule.md');
		const setViewState = vi.fn().mockResolvedValue(undefined);
		const rightLeaf = { setViewState } as unknown as WorkspaceLeaf;
		const getRightLeaf = vi.fn().mockReturnValue(rightLeaf);
		const revealLeaf = vi.fn().mockResolvedValue(undefined);
		const setActiveLeaf = vi.fn();
		const workspace = {
			getLeavesOfType: () => [noteLeaf],
			getRightLeaf,
			revealLeaf,
			setActiveLeaf,
		} as unknown as Workspace;

		await openSchedule(workspace);
		expect(getRightLeaf).toHaveBeenCalledWith(false);
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_SCHEDULE, state: {}, active: true });
		expect(revealLeaf).toHaveBeenCalledWith(rightLeaf);
		expect(setActiveLeaf).toHaveBeenCalledWith(rightLeaf, { focus: true });
	});

	test('openSchedule reveals an existing sidebar Schedule even when a Schedule note is open', async () => {
		const noteLeaf = makeLeaf('Schedule.md');
		const sidebarLeaf = makeLeaf();
		const getRightLeaf = vi.fn();
		const revealLeaf = vi.fn().mockResolvedValue(undefined);
		const setActiveLeaf = vi.fn();
		const workspace = {
			getLeavesOfType: () => [noteLeaf, sidebarLeaf],
			getRightLeaf,
			revealLeaf,
			setActiveLeaf,
		} as unknown as Workspace;

		await openSchedule(workspace);
		expect(getRightLeaf).not.toHaveBeenCalled();
		expect(revealLeaf).toHaveBeenCalledWith(sidebarLeaf);
		expect(setActiveLeaf).toHaveBeenCalledWith(sidebarLeaf, { focus: true });
	});

	test('addScheduleTab still adds the sidebar tab when only a Schedule note is open', async () => {
		const noteLeaf = makeLeaf('Schedule.md');
		const setViewState = vi.fn().mockResolvedValue(undefined);
		const rightLeaf = { setViewState } as unknown as WorkspaceLeaf;
		const getRightLeaf = vi.fn().mockReturnValue(rightLeaf);
		const workspace = {
			getLeavesOfType: () => [noteLeaf],
			getRightLeaf,
		} as unknown as Workspace;

		await addScheduleTab(workspace);
		expect(getRightLeaf).toHaveBeenCalledWith(false);
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_SCHEDULE, state: {}, active: false });
	});
});

describe('createScheduleNote and openNewScheduleNote', () => {
	test('creates Schedule.md (or numbered variant) with princelists: schedule frontmatter and opens it', async () => {
		const createdFile = { path: 'Lists/Schedule 1.md', basename: 'Schedule 1' } as TFile;
		const create = vi.fn().mockResolvedValue(createdFile);
		const setViewState = vi.fn().mockResolvedValue(undefined);
		const leaf = { setViewState } as unknown as WorkspaceLeaf;
		const app = {
			vault: { create },
			workspace: { getLeaf: () => leaf },
		} as unknown as App;
		const folder = { path: 'Lists', children: [{ name: 'Schedule.md' }] } as unknown as TFolder;

		const file = await createScheduleNote(app, folder);
		expect(create).toHaveBeenCalledWith('Lists/Schedule 1.md', '---\nprincelists: schedule\n---\n');
		expect(file).toBe(createdFile);

		await openNewScheduleNote(app, file);
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_SCHEDULE, state: { file: 'Lists/Schedule 1.md' } });
	});
});

describe('registerAutoSwitch with Schedule notes', () => {
	test('auto-switches princelists: schedule notes and honors Open as Markdown per leaf', async () => {
		const listeners = new Map<string, (...args: unknown[]) => void>();
		const setViewState = vi.fn().mockResolvedValue(undefined);
		const leaf = { setViewState } as unknown as WorkspaceLeaf;
		const scheduleFile = { path: 'Schedule.md', basename: 'Schedule' } as TFile;
		const listFile = { path: 'Tasks.md', basename: 'Tasks' } as TFile;
		let activeView: FakeMarkdownView | null = new FakeMarkdownView(leaf, scheduleFile, '---\nprincelists: schedule\n---\n');

		const plugin = {
			app: {
				workspace: {
					on: (event: string, cb: (...args: unknown[]) => void) => {
						listeners.set(event, cb);
						return {};
					},
					getActiveViewOfType: () => activeView,
				},
			},
			registerEvent: () => undefined,
		} as unknown as Plugin;

		registerAutoSwitch(plugin);
		listeners.get('file-open')?.(scheduleFile);
		await Promise.resolve();
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_SCHEDULE, state: { file: 'Schedule.md' } });

		// Choosing Markdown holds for that file in that leaf.
		setViewState.mockClear();
		await openAsMarkdown(leaf, scheduleFile);
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_MARKDOWN, state: { file: 'Schedule.md' } });
		setViewState.mockClear();
		listeners.get('active-leaf-change')?.();
		await Promise.resolve();
		expect(setViewState).not.toHaveBeenCalled();

		// Another marked note in the same leaf still auto-switches.
		activeView = new FakeMarkdownView(leaf, listFile, '---\nprincelists: true\n---\n');
		listeners.get('file-open')?.(listFile);
		await Promise.resolve();
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_LIST, state: { file: 'Tasks.md' } });

		// Explicit openAsSchedule clears the Markdown choice so auto-switch fires again later.
		setViewState.mockClear();
		await openAsSchedule(leaf, scheduleFile);
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_SCHEDULE, state: { file: 'Schedule.md' } });

		setViewState.mockClear();
		activeView = new FakeMarkdownView(leaf, scheduleFile, '---\nprincelists: schedule\n---\n');
		listeners.get('active-leaf-change')?.();
		await Promise.resolve();
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_SCHEDULE, state: { file: 'Schedule.md' } });
	});
});
