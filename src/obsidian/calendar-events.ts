import { debounce, TFile, TFolder, type Plugin } from 'obsidian';
import type { CalendarSyncEngine } from './calendar-sync';

const RESUME_DEBOUNCE_MS = 500;

/**
 * Registers vault, metadata-cache, startup, and foreground-resume listeners for calendar sync.
 * Uses only `registerEvent` and `registerDomEvent` so unloading cleans up every listener.
 */
export function registerCalendarEvents(plugin: Plugin, syncEngine: CalendarSyncEngine): void {
	const { app } = plugin;

	app.workspace.onLayoutReady(() => {
		plugin.registerEvent(
			app.vault.on('create', (file) => {
				if (file instanceof TFile) void syncEngine.syncFile(file.path);
			}),
		);
		plugin.registerEvent(
			app.vault.on('rename', (file, oldPath) => {
				void syncEngine.handleRename(oldPath, file.path, file instanceof TFolder);
			}),
		);
		plugin.registerEvent(
			app.vault.on('delete', (file) => {
				if (file instanceof TFile) void syncEngine.handleDelete(file.path);
			}),
		);
		void syncEngine.syncAll();
	});

	plugin.registerEvent(
		app.metadataCache.on('changed', (file) => {
			void syncEngine.syncFile(file.path);
		}),
	);

	// iOS does not always fire visibilitychange on Home-screen return, so combine all three.
	const resumeCatchUp = debounce(() => {
		void syncEngine.syncAll();
	}, RESUME_DEBOUNCE_MS, true);

	plugin.registerDomEvent(activeDocument, 'visibilitychange', () => {
		if (activeDocument.visibilityState === 'visible') resumeCatchUp();
	});
	plugin.registerDomEvent(window, 'focus', () => {
		resumeCatchUp();
	});
	plugin.registerDomEvent(window, 'pageshow', () => {
		resumeCatchUp();
	});
}
