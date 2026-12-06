import { Platform, type App, type TFile } from 'obsidian';
import { VIEW_TYPE_LIST } from '../constants';
import { openAsList } from '../obsidian/switch';
import { openCard } from './card';
import { revealCardTools } from './card-tools';
import { PrinceListView } from './list-view';

// An edit since the caller last read the list may have put another item on that line.
export function openItem(view: PrinceListView, titleLine: number, line: string): void {
	if (view.lines()[titleLine]?.text !== line) return;
	openCard(view, titleLine, !Platform.isMobile);
	view.card?.el.scrollIntoView({ block: 'nearest' });
	revealCardTools(view, () => {});
}

// Opens `file` in a tab that already shows it as a list, or a new tab, then opens the item on `titleLine`.
export async function openItemInListTab(app: App, file: TFile, titleLine: number, line: string): Promise<void> {
	const { workspace } = app;
	const shown = workspace.getLeavesOfType(VIEW_TYPE_LIST).find((leaf) => leaf.getViewState().state?.file === file.path);
	const leaf = shown ?? workspace.getLeaf('tab');
	if (!(leaf.view instanceof PrinceListView && leaf.view.file === file)) await openAsList(leaf, file);
	workspace.setActiveLeaf(leaf, { focus: true });
	if (leaf.view instanceof PrinceListView && leaf.view.file === file) openItem(leaf.view, titleLine, line);
}
