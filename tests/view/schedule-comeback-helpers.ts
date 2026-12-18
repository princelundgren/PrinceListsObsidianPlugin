import { vi } from 'vitest';
import type { Menu, TFile, ViewStateResult, WorkspaceLeaf } from 'obsidian';
import type { ArchiveDelay } from '../../src/obsidian/archive-delay';
import type { OverdueLook } from '../../src/obsidian/overdue-look';
import type { ScheduleView } from '../../src/view/schedule-view';

export const DUE_LIST = '---\nprincelists: true\n---\n- [x] Water ✔ 2026-12-10 08:00 🔁 every day ⏳ 2026-12-10\n';
export const REOPENED = '---\nprincelists: true\n---\n- [ ] Water 🔁 every day ⏳ 2026-12-15\n';
export const SCHEDULE_NOTE = '---\nprincelists: schedule\n---\n';
export const PLAIN_NOTE = '---\ntags: []\n---\nPlain note\n';

export function createObsidianMock() {
	class MockTFile { constructor(public path: string, public basename: string) {} }
	class MockScope {
		keys: Array<{ key: string | null; cb: () => unknown }> = [];
		register(_mods: string[] | null, key: string | null, cb: () => unknown): void { this.keys.push({ key, cb }); }
	}
	class ItemView {
		contentEl = document.body.createDiv();
		containerEl = document.body.createDiv();
		app: unknown = { scope: {} };
		scope: MockScope | null = null;
		private cleanups: Array<() => void> = [];
		constructor(public leaf: unknown) {}
		removeChild(): void {}
		register(cb: () => void): void { this.cleanups.push(cb); }
		registerEvent(): void {}
		registerDomEvent(el: EventTarget, type: string, cb: EventListener): void { el.addEventListener(type, cb); this.cleanups.push(() => el.removeEventListener(type, cb)); }
		onOpen(): Promise<void> { return Promise.resolve(); }
		onClose(): Promise<void> { for (const fn of this.cleanups.splice(0)) fn(); return Promise.resolve(); }
		onPaneMenu(): void {}
	}
	class FileView extends ItemView {
		allowNoFile = false;
		navigation = true;
		file: TFile | null = null;
		async setState(state: { file?: string }, _result: ViewStateResult): Promise<void> {
			if (state?.file) {
				const next = (this.app as { vault: { getFileByPath: (p: string) => TFile | null } }).vault.getFileByPath(state.file);
				if (this.file && this.file !== next) await this.onUnloadFile(this.file);
				if (next) await this.onLoadFile(next);
			} else if (this.file) await this.onUnloadFile(this.file);
		}
		onLoadFile(file: TFile): Promise<void> { this.file = file; return Promise.resolve(); }
		onUnloadFile(_file: TFile): Promise<void> { this.file = null; return Promise.resolve(); }
		onRename(_file: TFile): Promise<void> { return Promise.resolve(); }
		async onClose(): Promise<void> { if (this.file) await this.onUnloadFile(this.file); await super.onClose(); }
	}
	const Stub = class {};
	return {
		AbstractInputSuggest: Stub, Component: Stub, FileView, FuzzySuggestModal: Stub,
		ItemView, MarkdownRenderChild: Stub, Modal: Stub, Notice: Stub,
		Platform: { isMobile: false, isPhone: false }, Scope: MockScope, TFile: MockTFile, TextFileView: Stub,
		debounce: (fn: (...args: unknown[]) => void) => Object.assign(fn, { cancel: () => undefined }),
		getFrontMatterInfo: (text: string) => {
			const m = /^---(\r\n|\n|\r)([\s\S]*?)(\r\n|\n|\r)---(?:\r\n|\n|\r|$)/.exec(text);
			if (!m) return { exists: false, from: 0, to: 0, contentStart: 0, frontmatter: '' };
			const from = 3 + (m[1]?.length ?? 0);
			return { exists: true, from, to: from + (m[2]?.length ?? 0), contentStart: m[0].length, frontmatter: m[2] ?? '' };
		},
		getLanguage: () => 'en', parseFrontMatterTags: () => null,
		parseYaml: (yaml: string) => Object.fromEntries(yaml.split(/\r?\n/).flatMap((line) => {
			const i = line.indexOf(':');
			if (i === -1) return [];
			const raw = line.slice(i + 1).trim();
			return [[line.slice(0, i).trim(), raw === 'true' ? true : raw === 'false' ? false : raw]];
		})),
		prepareSimpleSearch: (w: string) => (t: string) => (t.toLowerCase().includes(w.toLowerCase()) ? { score: 0, matches: [[0, w.length]] } : null),
		setIcon: () => undefined, setTooltip: (el: HTMLElement, text: string) => el.setAttribute('aria-label', text),
	};
}

export function deferred<T = void>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
	return { promise, resolve, reject };
}

export function paneMenuTitles(view: ScheduleView): string[] {
	const titles: string[] = [];
	const menu = { addItem: (fn: (i: Record<string, unknown>) => void) => { const item: Record<string, unknown> = { setTitle: (t: string) => { titles.push(t); return item; }, setIcon: () => item, setChecked: () => item, onClick: () => item }; fn(item); } };
	view.onPaneMenu(menu as unknown as Menu, 'more-options');
	return titles;
}

export function triggerFindShortcut(view: ScheduleView): void {
	const scope = view.scope as unknown as { keys: Array<{ key: string | null; cb: () => unknown }> } | null;
	scope?.keys.find((entry) => entry.key === 'f')?.cb();
}

export function makeScheduleHarness(
	ScheduleViewClass: typeof ScheduleView,
	MockTFile: unknown,
	openViews: ScheduleView[],
	initialFiles: Record<string, string>,
) {
	const files = new Map<string, TFile>();
	const contents = new Map<string, string>();
	for (const [path, text] of Object.entries(initialFiles)) {
		const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '');
		files.set(path, new (MockTFile as new (p: string, b: string) => TFile)(path, name));
		contents.set(path, text);
	}
	const listeners = {
		activeLeaf: [] as Array<(leaf: WorkspaceLeaf | null) => void>,
		cache: [] as Array<(file: TFile, data: string, cache: unknown) => void>,
		rename: [] as Array<(file: TFile, oldPath: string) => void>,
		del: [] as Array<(file: TFile) => void>,
		setting: [] as Array<() => void>,
	};
	const setByList = vi.fn();
	const setViewState = vi.fn().mockResolvedValue(undefined);
	const leaf = { setViewState } as unknown as WorkspaceLeaf;
	const cachedRead = vi.fn(async (file: TFile) => contents.get(file.path) ?? '');
	const process = vi.fn(async (file: TFile, fn: (data: string) => string) => { const after = fn(contents.get(file.path) ?? ''); contents.set(file.path, after); return after; });
	const onSetting = (cb: () => void) => { listeners.setting.push(cb); return {}; };
	const archiveDelay = { ms: 86_400_000, onChange: onSetting } as unknown as ArchiveDelay;
	const overdueLook = {
		style: { label: 'date' as const, overdueColor: 'red' as const, todayColor: 'blue' as const, upcomingColor: 'none' as const, starColor: 'yellow' as const, tagColor: 'none' as const, defaultReminderTime: '09:00', animateCards: false },
		onChange: onSetting,
	} as unknown as OverdueLook;
	const view = new ScheduleViewClass(leaf, archiveDelay, overdueLook, () => 'always', { byList: () => true, setByList });
	openViews.push(view);
	view.app = {
		scope: {},
		vault: {
			cachedRead, process,
			getMarkdownFiles: () => [...files.values()],
			getFileByPath: (path: string) => files.get(path) ?? null,
			on: (event: string, cb: (file: TFile, oldPath?: string) => void) => { if (event === 'rename') listeners.rename.push(cb); else if (event === 'delete') listeners.del.push(cb); return {}; },
		},
		metadataCache: {
			getFileCache: (file: TFile) => ((contents.get(file.path) ?? '').includes('princelists: true') ? { frontmatter: { princelists: true } } : {}),
			on: (event: string, cb: (file: TFile, data: string, cache: unknown) => void) => { if (event === 'changed') listeners.cache.push(cb); return {}; },
		},
		workspace: { on: (event: string, cb: (leaf: WorkspaceLeaf | null) => void) => { if (event === 'active-leaf-change') listeners.activeLeaf.push(cb); return {}; } },
	} as unknown as typeof view.app;
	const flush = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); await view.enqueue(async () => undefined); };
	const openState = async (file?: string) => { await view.setState(file ? { file } : {}, { history: true }); await flush(); };
	const pauseNextRead = (path: string) => {
		const started = deferred();
		const gate = deferred<string>();
		let armed = true;
		cachedRead.mockImplementation(async (file: TFile) => {
			if (armed && file.path === path) { armed = false; started.resolve(); return gate.promise; }
			return contents.get(file.path) ?? '';
		});
		return { started, gate };
	};
	return { view, leaf, files, contents, cachedRead, process, setByList, setViewState, listeners, flush, openState, pauseNextRead };
}
