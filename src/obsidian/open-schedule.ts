import { normalizePath, type App, type TFile, type TFolder, type Workspace, type WorkspaceLeaf } from 'obsidian';
import { MARKER_KEY, SCHEDULE_MARKER, VIEW_TYPE_SCHEDULE } from '../constants';
import { nextUntitledName } from '../core/untitled';
import { openAsSchedule } from './switch';

function isSidebarSchedule(leaf: WorkspaceLeaf): boolean {
	const file = leaf.getViewState().state?.file;
	return typeof file !== 'string' || file.length === 0;
}

/** Shows the sidebar Schedule where it is open, else opens it in the right sidebar, and makes it active. */
export async function openSchedule(workspace: Workspace): Promise<void> {
	const open = workspace.getLeavesOfType(VIEW_TYPE_SCHEDULE).find(isSidebarSchedule);
	if (!open) {
		const leaf = workspace.getRightLeaf(false);
		if (!leaf) return;
		await leaf.setViewState({ type: VIEW_TYPE_SCHEDULE, state: {}, active: true });
		await workspace.revealLeaf(leaf);
		workspace.setActiveLeaf(leaf, { focus: true });
		return;
	}
	await workspace.revealLeaf(open);
	workspace.setActiveLeaf(open, { focus: true });
}

/** Adds the Schedule as a right-sidebar tab without showing it, unless one is open in the sidebar already. */
export async function addScheduleTab(workspace: Workspace): Promise<void> {
	if (workspace.getLeavesOfType(VIEW_TYPE_SCHEDULE).some(isSidebarSchedule)) return;
	const leaf = workspace.getRightLeaf(false);
	if (!leaf) return;
	await leaf.setViewState({ type: VIEW_TYPE_SCHEDULE, state: {}, active: false });
}

export async function createScheduleNote(app: App, folder: TFolder): Promise<TFile> {
	const taken = new Set(folder.children.map((child) => child.name));
	const path = normalizePath(`${folder.path}/${nextUntitledName(taken, 'Schedule')}.md`);
	return app.vault.create(path, `---\n${MARKER_KEY}: ${SCHEDULE_MARKER}\n---\n`);
}

export async function openNewScheduleNote(app: App, file: TFile): Promise<void> {
	const leaf = app.workspace.getLeaf('tab');
	await openAsSchedule(leaf, file);
}
