import { type App, Platform } from 'obsidian';
import { serialQueue } from '../core/queue';

export type CheckOutcome = 'pass' | 'fail' | 'skip' | 'info';

export function reportPlatform(): string {
	if (Platform.isDesktop) return 'desktop';
	if (Platform.isIosApp) return 'ios';
	if (Platform.isAndroidApp) return 'android';
	return Platform.isMobile ? 'mobile' : 'unknown';
}

export function reportFilePath(): string {
	return `Calendar checks (${reportPlatform()}).md`;
}

export class Report {
	readonly path = reportFilePath();
	private readonly enqueue = serialQueue((error) => {
		console.error('PrinceLists spike report write failed', error);
	});

	constructor(private readonly app: App) {}

	section(title: string): Promise<void> {
		const stamp = new Date().toISOString();
		return this.writeLine(`\n## ${title} (${stamp})\n`);
	}

	record(outcome: CheckOutcome, name: string, detail: string): Promise<void> {
		return this.writeLine(`- [${outcome}] ${name}: ${detail}\n`);
	}

	private writeLine(line: string): Promise<void> {
		return this.enqueue(async () => {
			const file = this.app.vault.getFileByPath(this.path);
			if (file) {
				await this.app.vault.append(file, line);
			} else {
				await this.app.vault.create(this.path, `# Calendar checks (${reportPlatform()})\n${line}`);
			}
		});
	}
}
