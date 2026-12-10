// @vitest-environment jsdom
import '../view/obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, CachedMetadata, PaneType, TFile, ViewState, WorkspaceLeaf } from 'obsidian';
import { VIEW_TYPE_LIST, VIEW_TYPE_MARKDOWN } from '../../src/constants';

const { isModEvent } = vi.hoisted(() => ({
	isModEvent: vi.fn<(evt?: MouseEvent | null) => PaneType | boolean>(() => false),
}));

vi.mock('obsidian', () => ({
	Component: class {},
	Keymap: { isModEvent },
	MarkdownRenderer: { render: vi.fn() },
	MarkdownView: class {},
	Menu: class {},
	parseLinktext: (linktext: string) => {
		const hash = linktext.indexOf('#');
		return hash === -1 ? { path: linktext, subpath: '' } : { path: linktext.slice(0, hash), subpath: linktext.slice(hash) };
	},
}));

const { openAsList, openAsMarkdown, openFileOrList, openInternalLink, takeRecordHistory } = await import('../../src/obsidian/switch');
const { handleLinkClick } = await import('../../src/view/notes');

const LIST_CACHE: CachedMetadata = { frontmatter: { princelists: true } };
const makeFile = (path: string) => ({ path }) as unknown as TFile;

function makeLeaf(initial: ViewState) {
	const historyDuringSetState: boolean[] = [];
	const setViewState = vi.fn(async (_state: ViewState) => {
		historyDuringSetState.push(takeRecordHistory(leaf));
	});
	const leaf = { getViewState: () => initial, setViewState } as unknown as WorkspaceLeaf;
	return { leaf, setViewState, historyDuringSetState };
}

function makeApp(leaf: WorkspaceLeaf, dest: Record<string, TFile | null> = {}, cache = new Map<TFile, CachedMetadata | null>()) {
	const getLeaf = vi.fn(() => leaf);
	const setActiveLeaf = vi.fn();
	const openLinkText = vi.fn(async () => {});
	const getFirstLinkpathDest = vi.fn((path: string, _sourcePath: string) => dest[path] ?? null);
	const getFileCache = vi.fn((file: TFile) => cache.get(file) ?? null);
	const app = { metadataCache: { getFirstLinkpathDest, getFileCache }, workspace: { getLeaf, setActiveLeaf, openLinkText } } as unknown as App;
	return { app, getLeaf, setActiveLeaf, openLinkText, getFirstLinkpathDest };
}

beforeEach(() => {
	vi.clearAllMocks();
	isModEvent.mockReturnValue(false);
	document.body.replaceChildren();
});

describe('openInternalLink', () => {
	test('opens a cached list straight in the list view and records history when replacing another list', async () => {
		const target = makeFile('Groceries.md');
		const { leaf, setViewState, historyDuringSetState } = makeLeaf({ type: VIEW_TYPE_LIST, state: { file: 'Work.md' } });
		const { app, getLeaf, setActiveLeaf, openLinkText } = makeApp(leaf, { Groceries: target }, new Map([[target, LIST_CACHE]]));

		await openInternalLink(app, 'Groceries', 'Work.md', false);

		expect(getLeaf).toHaveBeenCalledWith(false);
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_LIST, state: { file: 'Groceries.md' } });
		expect(historyDuringSetState).toEqual([true]);
		expect(takeRecordHistory(leaf)).toBe(false);
		expect(setActiveLeaf).toHaveBeenCalledWith(leaf, { focus: true });
		expect(openLinkText).not.toHaveBeenCalled();
	});

	test('opens a link with a subpath to a cached list straight at its top', async () => {
		const target = makeFile('Groceries.md');
		const { leaf, setViewState } = makeLeaf({ type: VIEW_TYPE_LIST, state: { file: 'Work.md' } });
		const { app, openLinkText, getFirstLinkpathDest } = makeApp(leaf, { Groceries: target }, new Map([[target, LIST_CACHE]]));

		await openInternalLink(app, 'Groceries#Produce', 'Work.md', false);

		expect(getFirstLinkpathDest).toHaveBeenCalledWith('Groceries', 'Work.md');
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_LIST, state: { file: 'Groceries.md' } });
		expect(openLinkText).not.toHaveBeenCalled();
	});

	test('passes newLeaf to getLeaf and does not record history on an empty new leaf', async () => {
		const target = makeFile('Groceries.md');
		const { leaf, setViewState, historyDuringSetState } = makeLeaf({ type: 'empty' });
		const { app, getLeaf, setActiveLeaf } = makeApp(leaf, { Groceries: target }, new Map([[target, LIST_CACHE]]));

		await openInternalLink(app, 'Groceries', 'Work.md', 'tab');

		expect(getLeaf).toHaveBeenCalledWith('tab');
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_LIST, state: { file: 'Groceries.md' } });
		expect(historyDuringSetState).toEqual([false]);
		expect(setActiveLeaf).toHaveBeenCalledWith(leaf, { focus: true });
	});

	test('skips setViewState when the target list is already shown as a list in that leaf', async () => {
		const target = makeFile('Groceries.md');
		const { leaf, setViewState } = makeLeaf({ type: VIEW_TYPE_LIST, state: { file: 'Groceries.md' } });
		const { app, setActiveLeaf, openLinkText } = makeApp(leaf, { '': target }, new Map([[target, LIST_CACHE]]));

		await openInternalLink(app, '#Produce', 'Groceries.md', false);

		expect(setViewState).not.toHaveBeenCalled();
		expect(setActiveLeaf).toHaveBeenCalledWith(leaf, { focus: true });
		expect(openLinkText).not.toHaveBeenCalled();
	});

	test('switches without recording history when the leaf already shows that same file as Markdown', async () => {
		const target = makeFile('Groceries.md');
		const { leaf, setViewState, historyDuringSetState } = makeLeaf({ type: VIEW_TYPE_MARKDOWN, state: { file: 'Groceries.md' } });
		const { app } = makeApp(leaf, { Groceries: target }, new Map([[target, LIST_CACHE]]));

		await openInternalLink(app, 'Groceries', 'Groceries.md', false);

		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_LIST, state: { file: 'Groceries.md' } });
		expect(historyDuringSetState).toEqual([false]);
	});

	test('falls back to openLinkText for a non-list note, an unresolved link, or an uncached target', async () => {
		const plain = makeFile('Notes.md');
		const fresh = makeFile('Fresh.md');
		const { leaf, setViewState } = makeLeaf({ type: VIEW_TYPE_LIST, state: { file: 'Work.md' } });
		const cache = new Map<TFile, CachedMetadata | null>([[plain, { frontmatter: { tags: ['work'] } }], [fresh, null]]);
		const { app, openLinkText } = makeApp(leaf, { Notes: plain, Fresh: fresh }, cache);

		await openInternalLink(app, 'Notes', 'Work.md', true);
		await openInternalLink(app, 'DoesNotExist', 'Work.md', false);
		await openInternalLink(app, 'Fresh', 'Work.md', false);

		expect(openLinkText).toHaveBeenNthCalledWith(1, 'Notes', 'Work.md', true);
		expect(openLinkText).toHaveBeenNthCalledWith(2, 'DoesNotExist', 'Work.md', false);
		expect(openLinkText).toHaveBeenNthCalledWith(3, 'Fresh', 'Work.md', false);
		expect(setViewState).not.toHaveBeenCalled();
	});

	test('falls back to openLinkText when that pane chose Open as Markdown for the target list', async () => {
		const target = makeFile('Groceries.md');
		const { leaf, setViewState } = makeLeaf({ type: VIEW_TYPE_LIST, state: { file: 'Work.md' } });
		await openAsMarkdown(leaf, target);
		setViewState.mockClear();
		const { app, openLinkText } = makeApp(leaf, { Groceries: target }, new Map([[target, LIST_CACHE]]));

		await openInternalLink(app, 'Groceries', 'Work.md', false);

		expect(openLinkText).toHaveBeenCalledWith('Groceries', 'Work.md', false);
		expect(setViewState).not.toHaveBeenCalled();
	});
});

describe('openAsList history flag', () => {
	test('clears the history flag if setViewState rejects', async () => {
		const leaf = { setViewState: vi.fn(async () => { throw new Error('failed'); }) } as unknown as WorkspaceLeaf;
		await expect(openAsList(leaf, makeFile('Groceries.md'), { history: true })).rejects.toThrow('failed');
		expect(takeRecordHistory(leaf)).toBe(false);
	});

	test('overlapping calls on the same leaf do not clear a newer history flag', async () => {
		const resolves: (() => void)[] = [];
		const leaf = { setViewState: vi.fn(() => new Promise<void>((r) => { resolves.push(r); })) } as unknown as WorkspaceLeaf;

		const p1 = openAsList(leaf, makeFile('A.md'), { history: true });
		const p2 = openAsList(leaf, makeFile('B.md'), { history: true });
		resolves[0]?.();
		await p1;
		expect(takeRecordHistory(leaf)).toBe(true);
		resolves[1]?.();
		await p2;
	});

	test('a non-history call clears an earlier pending history flag on the same leaf', async () => {
		const resolves: (() => void)[] = [];
		const leaf = { setViewState: vi.fn(() => new Promise<void>((r) => { resolves.push(r); })) } as unknown as WorkspaceLeaf;

		const p1 = openAsList(leaf, makeFile('A.md'), { history: true });
		const p2 = openAsList(leaf, makeFile('B.md'));
		expect(takeRecordHistory(leaf)).toBe(false);
		resolves.forEach((r) => r());
		await Promise.all([p1, p2]);
	});
});

describe('openFileOrList', () => {
	test('opens a cached list file directly even when its path contains #', async () => {
		const file = makeFile('Sprint #1.md');
		const { leaf, setViewState, historyDuringSetState } = makeLeaf({ type: VIEW_TYPE_MARKDOWN, state: { file: 'Dashboard.md' } });
		const { app, setActiveLeaf, openLinkText } = makeApp(leaf, {}, new Map([[file, LIST_CACHE]]));

		await openFileOrList(app, file, 'Dashboard.md', false);

		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_LIST, state: { file: 'Sprint #1.md' } });
		expect(historyDuringSetState).toEqual([true]);
		expect(setActiveLeaf).toHaveBeenCalledWith(leaf, { focus: true });
		expect(openLinkText).not.toHaveBeenCalled();
	});

	test('falls back to openLinkText when the file is not cached as a list', async () => {
		const file = makeFile('Plain.md');
		const { leaf, setViewState } = makeLeaf({ type: VIEW_TYPE_MARKDOWN, state: { file: 'Dashboard.md' } });
		const { app, openLinkText } = makeApp(leaf, {}, new Map([[file, null]]));

		await openFileOrList(app, file, 'Dashboard.md', 'split');

		expect(openLinkText).toHaveBeenCalledWith('Plain.md', 'Dashboard.md', 'split');
		expect(setViewState).not.toHaveBeenCalled();
	});
});

describe('handleLinkClick', () => {
	test('opens a clicked internal link to a list straight in the list view', async () => {
		const target = makeFile('Groceries.md');
		const { leaf, setViewState } = makeLeaf({ type: 'empty' });
		const { app, getLeaf, openLinkText } = makeApp(leaf, { Groceries: target }, new Map([[target, LIST_CACHE]]));
		isModEvent.mockReturnValue('tab');
		const link = document.body.appendChild(document.createElement('a'));
		link.classList.add('internal-link');
		link.setAttribute('data-href', 'Groceries');
		const evt = new MouseEvent('click', { bubbles: true, cancelable: true });

		expect(handleLinkClick(app, 'Work.md', evt, link)).toBe(true);
		await Promise.resolve();

		expect(evt.defaultPrevented).toBe(true);
		expect(getLeaf).toHaveBeenCalledWith('tab');
		expect(setViewState).toHaveBeenCalledWith({ type: VIEW_TYPE_LIST, state: { file: 'Groceries.md' } });
		expect(openLinkText).not.toHaveBeenCalled();
	});
});
