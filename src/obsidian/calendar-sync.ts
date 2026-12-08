import { Notice, type App } from 'obsidian';
import { diffFileEvents, diffServerEvents, type CalendarRecord, type SyncOp } from '../core/calendar-diff';
import type { DesiredEvent } from '../core/calendar-items';
import { isMarkerValue } from '../core/frontmatter';
import { dayOf } from '../core/when';
import { CalendarRequestError, type CalendarProvider } from './calendar-provider';
import {
	getCalendarProvider,
	getChosenCalendar,
	isCalendarEnabled,
	loadCalendarRecord,
	saveCalendarRecord,
	setCalendarEnabled,
	setCalendarTimeZone,
	setChosenCalendar,
	type CalendarProviderPreset,
	type ChosenCalendar,
} from './calendar-store';
import {
	buildInitialRecord,
	executeCalendarOps,
	InFlightTracker,
	readListDesiredEvents,
	sha256Hex,
} from './calendar-sync-ops';

const RETRY_DELAYS_MS = [60_000, 300_000, 900_000] as const;

export interface FirstSignInInspection {
	ops: SyncOp[];
	desiredByFile: Map<string, DesiredEvent[]>;
	serverIds?: Set<string>;
}

export interface CalendarSyncDeps {
	app: App;
	getDefaultHour: () => string;
	createProvider: () => CalendarProvider | null;
	notify?: (message: string) => void;
	hash?: (input: string) => Promise<string>;
	now?: () => Date;
	onLostRecord?: (inspection: FirstSignInInspection) => Promise<'send' | 'keep' | null>;
	onTurnOff?: (options: { deleteCalendar: boolean; provider: CalendarProviderPreset }) => Promise<void> | void;
}

export class CalendarSyncEngine {
	private readonly app: App;
	private readonly getDefaultHour: () => string;
	private readonly createProvider: () => CalendarProvider | null;
	private readonly notify: (message: string) => void;
	private readonly hash: (input: string) => Promise<string>;
	private readonly now: () => Date;
	private readonly onLostRecord?: (inspection: FirstSignInInspection) => Promise<'send' | 'keep' | null>;
	private readonly onTurnOff?: (options: { deleteCalendar: boolean; provider: CalendarProviderPreset }) => Promise<void> | void;
	private readonly inFlight = new InFlightTracker();

	private running = false;
	private turningOff = false;
	private pendingAll = false;
	private pendingForceDefaultHour = false;
	private pendingFullReconcile = false;
	private readonly pendingFiles = new Set<string>();
	private activeRun: Promise<void> | null = null;
	private retryTimer: number | null = null;
	private retryAttempt = 0;
	private outageNotified = false;
	private storageFailureNotified = false;
	private halted: 'unauthorized' | 'calendar-missing' | null = null;
	private disposed = false;

	constructor(deps: CalendarSyncDeps) {
		this.app = deps.app;
		this.getDefaultHour = deps.getDefaultHour;
		this.createProvider = deps.createProvider;
		this.notify = deps.notify ?? ((msg) => { new Notice(msg); });
		this.hash = deps.hash ?? sha256Hex;
		this.now = deps.now ?? (() => new Date());
		this.onLostRecord = deps.onLostRecord;
		this.onTurnOff = deps.onTurnOff;
	}

	resetHalt(): void {
		this.halted = null;
		this.outageNotified = false;
		this.storageFailureNotified = false;
		this.retryAttempt = 0;
		this.clearRetryTimer();
	}

	/** Clears queued work and waits for any in-flight sync run to finish. */
	async pauseAndDrain(): Promise<void> {
		const clearQueued = (): void => {
			this.clearRetryTimer();
			this.pendingFiles.clear();
			this.pendingAll = false;
			this.pendingForceDefaultHour = false;
			this.pendingFullReconcile = false;
		};
		clearQueued();
		while (this.activeRun) {
			await this.activeRun.catch(() => undefined);
			clearQueued();
		}
	}

	syncFile(path: string): Promise<void> {
		if (!this.canSync()) return Promise.resolve();
		this.pendingFiles.add(path);
		return this.drainQueue();
	}

	syncAll(options?: { forceDefaultHour?: boolean }): Promise<void> {
		if (!this.canSync()) return Promise.resolve();
		this.pendingAll = true;
		if (options?.forceDefaultHour) this.pendingForceDefaultHour = true;
		return this.drainQueue();
	}

	handleRename(oldPath: string, newPath: string, isFolder: boolean): Promise<void> {
		if (!this.canSync()) return Promise.resolve();
		if (!isFolder) {
			this.pendingFiles.add(oldPath);
			this.pendingFiles.add(newPath);
			return this.drainQueue();
		}
		const record = loadCalendarRecord(this.app);
		if (record === null) {
			this.pendingAll = true;
			return this.drainQueue();
		}
		const oldPrefix = `${oldPath}/`;
		const newPrefix = `${newPath}/`;
		for (const path of Object.keys(record)) {
			if (path.startsWith(oldPrefix)) this.pendingFiles.add(path);
		}
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (!file.path.startsWith(newPrefix)) continue;
			const cache = this.app.metadataCache.getFileCache(file);
			if (cache !== null && !isMarkerValue(cache.frontmatter)) continue;
			this.pendingFiles.add(file.path);
		}
		return this.drainQueue();
	}

	handleDelete(path: string): Promise<void> {
		if (!this.canSync()) return Promise.resolve();
		this.pendingFiles.add(path);
		return this.drainQueue();
	}

	async inspectFirstSignIn(
		providerOverride?: CalendarProvider,
		calendarOverride?: ChosenCalendar,
		options?: { forceDefaultHour?: boolean },
	): Promise<FirstSignInInspection> {
		const calendar = calendarOverride ?? getChosenCalendar(this.app);
		const provider = providerOverride ?? this.createProvider();
		if (!calendar || !provider) throw new CalendarRequestError('transient', 'Calendar sign-in is incomplete.');
		const desiredByFile = await this.extractAllVaultLists(calendar.id);
		const serverEvents = await provider.listEvents(calendar.url);
		return {
			ops: diffServerEvents([...desiredByFile.values()].flat(), serverEvents, options),
			desiredByFile,
			serverIds: new Set(serverEvents.map((ev) => ev.id)),
		};
	}

	applyFirstSignIn(
		mode: 'send' | 'keep',
		inspection?: FirstSignInInspection,
		providerOverride?: CalendarProvider,
		calendarOverride?: ChosenCalendar,
	): Promise<boolean> {
		if (this.disposed || this.turningOff) return Promise.resolve(false);
		return this.withExclusiveRun(() => {
			if (this.disposed || this.turningOff) return Promise.resolve(false);
			return this.applyFirstSignInInternal(mode, inspection, providerOverride, calendarOverride);
		});
	}

	private async applyFirstSignInInternal(
		mode: 'send' | 'keep',
		inspection?: FirstSignInInspection,
		providerOverride?: CalendarProvider,
		calendarOverride?: ChosenCalendar,
		forceDefaultHour = false,
	): Promise<boolean> {
		const calendar = calendarOverride ?? getChosenCalendar(this.app);
		const provider = providerOverride ?? this.createProvider();
		if (!calendar || !provider) return false;

		const data = inspection ?? await this.inspectFirstSignIn(provider, calendar, { forceDefaultHour });
		if (this.disposed || this.turningOff) return false;
		if (mode === 'keep') {
			if (!saveCalendarRecord(this.app, buildInitialRecord(data.desiredByFile, new Set(), data.serverIds))) {
				return this.failWriteAhead();
			}
			this.pendingFullReconcile = false;
			this.resetHalt();
			return true;
		}
		const pendingIds = new Set(data.ops.map((op) => (op.kind === 'delete' ? op.id : op.event.id)));
		const record = buildInitialRecord(data.desiredByFile, pendingIds, data.serverIds);
		if (!saveCalendarRecord(this.app, record)) {
			this.failWriteAhead();
			if (this.halted === null) this.pendingFullReconcile = true;
			return false;
		}
		const fileMap = new Map<string, string>();
		for (const [path, events] of data.desiredByFile) {
			for (const ev of events) fileMap.set(ev.id, path);
		}
		const failed = await executeCalendarOps({
			app: this.app,
			provider,
			calendarUrl: calendar.url,
			ops: data.ops,
			record,
			fileMap,
			forceDefaultHour,
			inFlight: this.inFlight,
			onRefused: (summary) => this.notify(`Calendar server refused reminder "${summary}".`),
			onDeleteRefused: (summary) => this.notifyDeleteRefused(summary),
			onError: (err) => this.handleError(err),
			onWriteAheadFailure: () => { this.failWriteAhead(); },
			onInDoubt: () => this.scheduleRetry(),
		});
		if (!failed) {
			if (!saveCalendarRecord(this.app, record)) return this.failWriteAhead();
			this.pendingFullReconcile = false;
			this.resetHalt();
			return true;
		}
		if (this.halted === null) {
			this.pendingFullReconcile = true;
			if (this.retryTimer === null) this.scheduleRetry();
		}
		return false;
	}

	async sendAllAgain(): Promise<void> {
		if (this.disposed || this.turningOff || !isCalendarEnabled(this.app)) return;
		await this.withExclusiveRun(async () => {
			if (this.disposed || this.turningOff || !isCalendarEnabled(this.app)) return;
			this.resetHalt();
			const forceDefaultHour = this.pendingForceDefaultHour;
			this.pendingForceDefaultHour = false;
			try {
				const ok = await this.applyFirstSignInInternal('send', undefined, undefined, undefined, forceDefaultHour);
				if (!ok && forceDefaultHour) this.pendingForceDefaultHour = true;
			} catch (err) {
				if (forceDefaultHour) this.pendingForceDefaultHour = true;
				this.handleError(err);
				if (this.halted === null) {
					this.pendingFullReconcile = true;
				}
			}
		});
	}

	async turnOff(deleteCalendar: boolean): Promise<boolean> {
		this.turningOff = true;
		try {
			await this.pauseAndDrain();
			const calendar = getChosenCalendar(this.app);
			const activeProvider = getCalendarProvider(this.app);
			if (deleteCalendar && calendar) {
				const provider = this.createProvider();
				if (!provider) {
					this.notify("Couldn't delete the calendar because sign-in details are missing.");
					return false;
				}
				try {
					await provider.deleteCalendar(calendar.url);
				} catch {
					this.notify("Couldn't delete the calendar. Calendar sync stays on so you can try again.");
					return false;
				}
				setChosenCalendar(this.app, null);
				saveCalendarRecord(this.app, null);
			}
			await this.onTurnOff?.({ deleteCalendar, provider: activeProvider });
			if (activeProvider === 'google') {
				setChosenCalendar(this.app, null);
				setCalendarTimeZone(this.app, null);
				saveCalendarRecord(this.app, null);
			}
			setCalendarEnabled(this.app, false);
			this.resetHalt();
			return true;
		} finally {
			this.turningOff = false;
		}
	}

	dispose(): void {
		this.disposed = true;
		this.clearRetryTimer();
	}

	private canSync(): boolean {
		return (
			!this.disposed
			&& !this.turningOff
			&& isCalendarEnabled(this.app)
			&& this.halted === null
			&& getChosenCalendar(this.app) !== null
		);
	}

	private async withExclusiveRun<T>(fn: () => Promise<T>): Promise<T> {
		while (this.activeRun) {
			await this.activeRun.catch(() => undefined);
		}
		this.running = true;
		const run = fn();
		const tracked: Promise<void> = run.then(() => undefined, () => undefined).finally(() => {
			if (this.activeRun === tracked) {
				this.running = false;
				this.activeRun = null;
			}
		});
		this.activeRun = tracked;
		try {
			return await run;
		} finally {
			await tracked;
			if (this.canSync() && !this.pendingFullReconcile && (this.pendingAll || this.pendingFiles.size > 0)) {
				void this.drainQueue();
			}
		}
	}

	private drainQueue(): Promise<void> {
		if (this.running && this.activeRun) return this.activeRun;
		this.running = true;
		const tracked = this.runLoop().finally(() => {
			if (this.activeRun === tracked) {
				this.running = false;
				this.activeRun = null;
			}
		});
		this.activeRun = tracked;
		return tracked;
	}

	private async runLoop(): Promise<void> {
		while (
			!this.disposed
			&& this.canSync()
			&& ((this.pendingFullReconcile && this.retryTimer === null) || this.pendingAll || this.pendingFiles.size > 0)
		) {
			if (this.pendingFullReconcile && this.retryTimer === null) {
				const forceDefaultHour = this.pendingForceDefaultHour;
				this.pendingAll = false;
				this.pendingForceDefaultHour = false;
				this.pendingFiles.clear();
				try {
					const ok = await this.applyFirstSignInInternal('send', undefined, undefined, undefined, forceDefaultHour);
					if (!ok) {
						if (forceDefaultHour) this.pendingForceDefaultHour = true;
						break;
					}
				} catch (err) {
					if (forceDefaultHour) this.pendingForceDefaultHour = true;
					this.handleError(err);
					break;
				}
				continue;
			}
			const runAll = this.pendingAll;
			const forceDefaultHour = runAll && this.pendingForceDefaultHour;
			this.pendingAll = false;
			if (runAll) this.pendingForceDefaultHour = false;
			const files = runAll ? null : [...this.pendingFiles];
			this.pendingFiles.clear();
			const ok = runAll ? await this.runFullCheck(forceDefaultHour) : await this.runFilesCheck(files ?? [], false, false);
			if (!ok) {
				if (runAll && forceDefaultHour) this.pendingForceDefaultHour = true;
				break;
			}
		}
	}

	private async runFullCheck(forceDefaultHour: boolean): Promise<boolean> {
		const calendar = getChosenCalendar(this.app);
		const provider = this.createProvider();
		if (!calendar || !provider) return false;

		const record = loadCalendarRecord(this.app);
		if (record === null) {
			if (this.pendingFullReconcile && this.retryTimer !== null) return false;
			try {
				const inspection = await this.inspectFirstSignIn(provider, calendar, { forceDefaultHour });
				if (!this.canSync()) return false;
				if (inspection.ops.length === 0) {
					return await this.applyFirstSignInInternal('keep', inspection, provider, calendar, forceDefaultHour);
				}
				const choice = this.onLostRecord ? await this.onLostRecord(inspection) : 'send';
				if (choice === null || !this.canSync()) return false;
				return await this.applyFirstSignInInternal(choice, inspection, provider, calendar, forceDefaultHour);
			} catch (err) {
				this.handleError(err);
				return false;
			}
		}

		const paths = new Set<string>(Object.keys(record));
		for (const file of this.app.vault.getMarkdownFiles()) {
			const cache = this.app.metadataCache.getFileCache(file);
			if (cache === null || !isMarkerValue(cache.frontmatter)) continue;
			paths.add(file.path);
		}
		return this.runFilesCheck([...paths], forceDefaultHour, true);
	}

	private async runFilesCheck(paths: string[], forceDefaultHour: boolean, isFullCheck: boolean): Promise<boolean> {
		const calendar = getChosenCalendar(this.app);
		const provider = this.createProvider();
		if (!calendar || !provider) return false;

		const record = loadCalendarRecord(this.app);
		if (record === null) {
			return this.runFullCheck(forceDefaultHour);
		}
		const today = dayOf(this.now());
		const defaultHour = this.getDefaultHour();
		let didNetworkWork = false;

		for (const path of paths) {
			if (!this.canSync()) return false;
			let desired: DesiredEvent[];
			let isList: boolean;
			try {
				({ desired, isList } = await readListDesiredEvents({
					app: this.app,
					path,
					calendarId: calendar.id,
					defaultHour,
					today,
					hash: this.hash,
				}));
			} catch (err) {
				this.handleError(err);
				return false;
			}
			if (!isList && !(path in record)) continue;

			const ops = diffFileEvents(desired, record[path], { forceDefaultHour });
			if (ops.length === 0) {
				if (isList && !(path in record)) {
					record[path] = {};
					if (!saveCalendarRecord(this.app, record)) return this.failWriteAhead();
				} else if (!isList && path in record) {
					delete record[path];
					if (!saveCalendarRecord(this.app, record)) return this.failWriteAhead();
				}
				continue;
			}

			record[path] ??= {};
			const fileMap = new Map(ops.map((op) => [op.kind === 'delete' ? op.id : op.event.id, path]));
			const failed = await executeCalendarOps({
				app: this.app,
				provider,
				calendarUrl: calendar.url,
				ops,
				record,
				fileMap,
				forceDefaultHour,
				inFlight: this.inFlight,
				onRefused: (summary) => this.notify(`Calendar server refused reminder "${summary}".`),
				onDeleteRefused: (summary) => this.notifyDeleteRefused(summary),
				onError: (err) => this.handleError(err),
				onWriteAheadFailure: () => { this.failWriteAhead(); },
				onInDoubt: () => this.scheduleRetry(),
			});
			if (failed) return false;
			didNetworkWork = true;
			if (!isList && Object.keys(record[path] ?? {}).length === 0) {
				delete record[path];
				saveCalendarRecord(this.app, record);
			}
		}
		if (!hasAnyInDoubt(record) && !this.pendingFullReconcile && (didNetworkWork || isFullCheck)) {
			this.outageNotified = false;
			this.storageFailureNotified = false;
			this.retryAttempt = 0;
			this.clearRetryTimer();
		}
		return true;
	}

	private notifyDeleteRefused(summary: string | null): void {
		this.notify(
			summary
				? `Calendar server refused to remove reminder "${summary}".`
				: 'Calendar server refused to remove a reminder.',
		);
	}

	private failWriteAhead(): false {
		if (!this.storageFailureNotified) {
			this.storageFailureNotified = true;
			this.notify("Couldn't save calendar sync state to local storage.");
		}
		this.scheduleRetry();
		return false;
	}

	private handleError(err: unknown): void {
		if (err instanceof CalendarRequestError && err.kind === 'unauthorized') {
			this.halted = 'unauthorized';
			this.clearRetryTimer();
			const message = getCalendarProvider(this.app) === 'google'
				? 'Google Calendar sign-in expired. Sign in again in PrinceLists settings.'
				: 'Calendar sync sign-in was rejected. Check your app password in PrinceLists settings.';
			this.notify(message);
			return;
		}
		if (err instanceof CalendarRequestError && err.kind === 'calendar-missing') {
			this.halted = 'calendar-missing';
			this.clearRetryTimer();
			this.notify("PrinceLists' calendar was deleted. Choose or create a calendar in PrinceLists settings.");
			return;
		}
		if (!this.outageNotified) {
			this.outageNotified = true;
			this.notify("Couldn't reach the calendar server. Calendar sync will retry automatically.");
		}
		this.scheduleRetry(err instanceof CalendarRequestError ? err.retryAfterMs : undefined);
	}

	private scheduleRetry(retryAfterMs?: number): void {
		if (this.disposed || this.halted !== null) return;
		this.clearRetryTimer();
		const base = RETRY_DELAYS_MS[Math.min(this.retryAttempt, RETRY_DELAYS_MS.length - 1)] as number;
		const delay = retryAfterMs !== undefined ? Math.max(base, retryAfterMs) : base;
		this.retryAttempt++;
		this.retryTimer = window.setTimeout(() => {
			this.retryTimer = null;
			void this.syncAll();
		}, delay);
	}

	private clearRetryTimer(): void {
		if (this.retryTimer !== null) {
			window.clearTimeout(this.retryTimer);
			this.retryTimer = null;
		}
	}

	private async extractAllVaultLists(calendarId: string): Promise<Map<string, DesiredEvent[]>> {
		const map = new Map<string, DesiredEvent[]>();
		const today = dayOf(this.now());
		const defaultHour = this.getDefaultHour();
		for (const file of this.app.vault.getMarkdownFiles()) {
			const cache = this.app.metadataCache.getFileCache(file);
			if (cache !== null && !isMarkerValue(cache.frontmatter)) continue;
			const { desired, isList } = await readListDesiredEvents({
				app: this.app,
				path: file.path,
				calendarId,
				defaultHour,
				today,
				hash: this.hash,
			});
			if (isList) map.set(file.path, desired);
		}
		return map;
	}
}

function hasAnyInDoubt(record: CalendarRecord): boolean {
	for (const entries of Object.values(record)) {
		for (const ev of Object.values(entries)) {
			if (ev.inDoubt) return true;
		}
	}
	return false;
}
