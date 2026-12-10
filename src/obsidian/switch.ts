import { MarkdownView, parseLinktext, type App, type PaneType, type Plugin, type TFile, type Workspace, type WorkspaceLeaf } from 'obsidian';
import { VIEW_TYPE_LIST, VIEW_TYPE_MARKDOWN, VIEW_TYPE_SCHEDULE } from '../constants';
import { isMarkerValue } from '../core/frontmatter';
import { isListText, isScheduleText } from './marker';

// The notes each pane was told to "Open as Markdown". A choice holds for that note in that pane, so
// another list or Schedule opened there still switches, until the note is switched back or Obsidian
// restarts. Keyed by the TFile, not its path, so a rename or move keeps the choice: the vault's
// `rename` event passes that same file with its new path.
const markdownChosen = new WeakMap<WorkspaceLeaf, WeakSet<TFile>>();

function choseMarkdown(leaf: WorkspaceLeaf, file: TFile): boolean {
	return markdownChosen.get(leaf)?.has(file) ?? false;
}

// The note each pane is switching to. Both events can find the Markdown view before setViewState
// replaces it (observed in 1.15.1).
const switchingTo = new WeakMap<WorkspaceLeaf, TFile>();

// The same check runs on `file-open` and `active-leaf-change`, and the first event that finds the
// view's text loaded switches: a switch made while the leaf is still loading is ignored. A note
// opened in the same tab is loaded by `file-open`. A new tab fires `active-leaf-change` once before
// its text loads and once after (observed in 1.14.4). `active-leaf-change` fires on every file load
// in the active leaf, so markdownChosen is what keeps it from pushing a pane straight back after
// "Open as Markdown".
export function registerAutoSwitch(plugin: Plugin): void {
	const { workspace } = plugin.app;
	plugin.registerEvent(
		workspace.on('file-open', (file) => {
			// `file-open` also fires for embeds, canvas nodes and keyboard navigation in the file
			// explorer, so only the active Markdown view showing this very file counts.
			if (file && workspace.getActiveViewOfType(MarkdownView)?.file === file) {
				switchActiveIfMarked(workspace);
			}
		}),
	);
	plugin.registerEvent(workspace.on('active-leaf-change', () => switchActiveIfMarked(workspace)));
}

function switchActiveIfMarked(workspace: Workspace): void {
	const view = workspace.getActiveViewOfType(MarkdownView);
	// `data` is unset until the text loads (observed), and a later event decides then. It only
	// gates: the marker is read from getViewData, the editor's text, because `data` waits for the
	// 2-second save and would still hold a marker the user just deleted.
	if (!view?.file || !view.data || switchingTo.get(view.leaf) === view.file || choseMarkdown(view.leaf, view.file)) return;
	const text = view.getViewData();
	if (isListText(text)) void switchTo(view.leaf, view.file, VIEW_TYPE_LIST);
	else if (isScheduleText(text)) void switchTo(view.leaf, view.file, VIEW_TYPE_SCHEDULE);
}

async function switchTo(leaf: WorkspaceLeaf, file: TFile, type: typeof VIEW_TYPE_LIST | typeof VIEW_TYPE_SCHEDULE): Promise<void> {
	switchingTo.set(leaf, file);
	try {
		if (type === VIEW_TYPE_LIST) await openAsList(leaf, file);
		else await openAsSchedule(leaf, file);
	} finally {
		if (switchingTo.get(leaf) === file) switchingTo.delete(leaf);
	}
}

// Leaves whose next list-view setState is a navigation rather than a view-type switch on the same
// note, so Back returns to the note or list the user came from. Keyed by a per-call token so
// overlapping `openAsList` calls on the same leaf don't clear each other's flag.
const recordHistory = new WeakMap<WorkspaceLeaf, symbol>();

export function takeRecordHistory(leaf: WorkspaceLeaf): boolean {
	return recordHistory.delete(leaf);
}

// Through setViewState, never openFile: Markdown is the view `.md` files open in.
// Both update markdownChosen before awaiting setViewState, because `file-open` and
// `active-leaf-change` can fire during the switch.
export async function openAsList(leaf: WorkspaceLeaf, file: TFile, options?: { history?: boolean }): Promise<void> {
	markdownChosen.get(leaf)?.delete(file);
	const token = options?.history ? Symbol() : null;
	if (token) recordHistory.set(leaf, token);
	else recordHistory.delete(leaf);
	try {
		await leaf.setViewState({ type: VIEW_TYPE_LIST, state: { file: file.path } });
	} finally {
		if (token && recordHistory.get(leaf) === token) recordHistory.delete(leaf);
	}
}

// Opens `file` straight in the list view in the pane `newLeaf` picks (matching `openLinkText`),
// avoiding the Markdown flash. Returns false without switching when that pane chose "Open as
// Markdown" for `file`, so callers fall back to `openLinkText`.
export async function openListFile(app: App, file: TFile, newLeaf: PaneType | boolean = false): Promise<boolean> {
	const leaf = app.workspace.getLeaf(newLeaf);
	if (choseMarkdown(leaf, file)) return false;
	const current = leaf.getViewState();
	if (!(current.type === VIEW_TYPE_LIST && current.state?.file === file.path)) {
		const history = current.type !== 'empty' && current.state?.file !== file.path;
		await openAsList(leaf, file, { history });
	}
	app.workspace.setActiveLeaf(leaf, { focus: true });
	return true;
}

// Opens a known file straight in the list view when cached frontmatter marks it as a list,
// otherwise falls back to `openLinkText` (which auto-switch still catches if uncached).
export async function openFileOrList(
	app: App,
	file: TFile,
	sourcePath: string,
	newLeaf: PaneType | boolean = false,
): Promise<void> {
	if (isMarkerValue(app.metadataCache.getFileCache(file)?.frontmatter) && await openListFile(app, file, newLeaf)) {
		return;
	}
	await app.workspace.openLinkText(file.path, sourcePath, newLeaf);
}

// Opens an internal link straight in the list view when its target is a cached list (including
// links with a subpath, which open at the top of the list with no flash). Non-lists, unresolved
// links (which create the note) and uncached targets keep `openLinkText`.
export async function openInternalLink(
	app: App,
	linktext: string,
	sourcePath: string,
	newLeaf: PaneType | boolean = false,
): Promise<void> {
	const { path } = parseLinktext(linktext);
	const target = app.metadataCache.getFirstLinkpathDest(path, sourcePath);
	if (target && isMarkerValue(app.metadataCache.getFileCache(target)?.frontmatter) && await openListFile(app, target, newLeaf)) {
		return;
	}
	await app.workspace.openLinkText(linktext, sourcePath, newLeaf);
}

export async function openAsSchedule(leaf: WorkspaceLeaf, file: TFile): Promise<void> {
	markdownChosen.get(leaf)?.delete(file);
	await leaf.setViewState({ type: VIEW_TYPE_SCHEDULE, state: { file: file.path } });
}

export async function openAsMarkdown(leaf: WorkspaceLeaf, file: TFile): Promise<void> {
	const files = markdownChosen.get(leaf) ?? new WeakSet<TFile>();
	markdownChosen.set(leaf, files.add(file));
	await leaf.setViewState({ type: VIEW_TYPE_MARKDOWN, state: { file: file.path } });
}

// Beside the list, with the caret at the end of `line`, where Markdown's own editing tools work.
export async function editInMarkdown(workspace: Workspace, file: TFile, line: number): Promise<void> {
	const leaf = workspace.getLeaf('split');
	await openAsMarkdown(leaf, file);
	if (!(leaf.view instanceof MarkdownView)) return;
	const { editor } = leaf.view;
	const caretLine = Math.min(line, editor.lastLine());
	const at = { line: caretLine, ch: editor.getLine(caretLine).length };
	workspace.setActiveLeaf(leaf, { focus: true });
	editor.setCursor(at);
	editor.scrollIntoView({ from: at, to: at }, true);
	// Making the leaf active doesn't focus its editor on mobile.
	editor.focus();
}
