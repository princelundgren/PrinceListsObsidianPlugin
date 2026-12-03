import { type App, type EventRef, Notice, type Plugin, TAbstractFile } from 'obsidian';
import { Report } from './report';

function isReportFile(path: string): boolean {
	const name = path.split('/').pop() ?? path;
	return name.startsWith('Calendar checks');
}

function describeNonAscii(text: string): string {
	const parts: string[] = [];
	for (const ch of text) {
		const code = ch.codePointAt(0);
		if (code !== undefined && code > 0x7f) {
			parts.push(`${ch}=U+${code.toString(16).toUpperCase().padStart(4, '0')}`);
		}
	}
	return parts.length > 0 ? parts.join(' ') : 'ASCII-only';
}

export class VaultWatcher {
	private active = false;
	private refs: EventRef[] = [];
	private visHandler: (() => void) | null = null;
	private report: Report | null = null;

	constructor(private readonly plugin: Plugin) {}

	toggle(): void {
		if (this.active) {
			this.stop();
			new Notice('Vault watcher stopped.');
		} else {
			this.start();
			new Notice('Vault watcher started.');
		}
	}

	stop(): void {
		for (const ref of this.refs) {
			this.plugin.app.metadataCache.offref(ref);
			this.plugin.app.vault.offref(ref);
		}
		this.refs = [];
		if (this.visHandler) {
			activeDocument.removeEventListener('visibilitychange', this.visHandler);
			this.visHandler = null;
		}
		if (this.active && this.report) {
			void this.report.record('info', 'Vault watcher', 'stopped');
		}
		this.active = false;
	}

	private start(): void {
		const { app } = this.plugin;
		const report = new Report(app);
		this.report = report;
		this.active = true;
		void report.section('Watch the vault');
		void report.record('info', 'Vault watcher', 'started');

		const logEvent = (kind: string, path: string) => {
			if (isReportFile(path)) return;
			void report.record('info', kind, `${path} at ${new Date().toISOString()}`);
		};

		const changedRef = app.metadataCache.on('changed', (file) => logEvent('metadataCache.changed', file.path));
		const createRef = app.vault.on('create', (file: TAbstractFile) => logEvent('vault.create', file.path));
		const renameRef = app.vault.on('rename', (file: TAbstractFile, oldPath: string) =>
			logEvent('vault.rename', `${oldPath} -> ${file.path}`),
		);
		const deleteRef = app.vault.on('delete', (file: TAbstractFile) => logEvent('vault.delete', file.path));

		this.plugin.registerEvent(changedRef);
		this.plugin.registerEvent(createRef);
		this.plugin.registerEvent(renameRef);
		this.plugin.registerEvent(deleteRef);
		this.refs = [changedRef, createRef, renameRef, deleteRef];

		this.visHandler = () => {
			void report.record('info', 'visibilitychange', `state=${activeDocument.visibilityState} at ${new Date().toISOString()}`);
		};
		this.plugin.registerDomEvent(activeDocument, 'visibilitychange', this.visHandler);
	}
}

export async function listPathsCheck(app: App): Promise<void> {
	const report = new Report(app);
	await report.section('List paths');
	const files = app.vault
		.getMarkdownFiles()
		.filter((file) => !isReportFile(file.path))
		.sort((a, b) => a.path.localeCompare(b.path));
	for (const file of files) {
		await report.record('info', 'Path', `${file.path} [${describeNonAscii(file.path)}]`);
	}
	new Notice(`Listed ${files.length} paths in ${report.path}.`);
}
