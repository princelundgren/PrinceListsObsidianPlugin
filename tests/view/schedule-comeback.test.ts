// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import './obsidian-dom';
import { DUE_LIST, PLAIN_NOTE, REOPENED, SCHEDULE_NOTE, deferred, makeScheduleHarness, paneMenuTitles, triggerFindShortcut } from './schedule-comeback-helpers';

vi.mock('obsidian', async () => (await import('./schedule-comeback-helpers')).createObsidianMock());

const { TFile: MockTFile } = await import('obsidian');
const { bringBackInSchedule } = await import('../../src/view/come-back');
const { OPEN_AS_MARKDOWN_CLASS } = await import('../../src/view/render-list');
const { ScheduleView } = await import('../../src/view/schedule-view');

const openViews: Array<InstanceType<typeof ScheduleView>> = [];

const makeHarness = (files: Record<string, string>) => makeScheduleHarness(ScheduleView, MockTFile, openViews, files);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date(2026, 11, 15, 10));
	vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});

afterEach(async () => {
	for (const view of openViews.splice(0)) await view.onClose();
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.body.replaceChildren();
});

test('notASchedule pane writes no list files before setState, on open, refresh, focus, visibilitychange, vault/setting events, shortcuts, menu, or close', async () => {
	const { view, leaf, files, contents, process, setByList, listeners, flush, openState } = makeHarness({ 'Tasks.md': DUE_LIST, 'Plain.md': PLAIN_NOTE });
	await view.onOpen();
	for (const cb of listeners.activeLeaf) cb(leaf);
	window.dispatchEvent(new Event('focus'));
	triggerFindShortcut(view);
	await flush();
	expect(process).not.toHaveBeenCalled();
	expect(view.lists.size).toBe(0);
	expect(view.filter).toBeNull();
	expect(paneMenuTitles(view)).toEqual([]);

	await openState('Plain.md');
	expect(view.notASchedule).toBe(true);
	expect(view.lists.size).toBe(0);
	expect(process).not.toHaveBeenCalled();
	expect(paneMenuTitles(view)).toEqual(['Open as Markdown']);
	const fallbackBtn = view.contentEl.querySelector(`.${OPEN_AS_MARKDOWN_CLASS}`);

	vi.setSystemTime(new Date(2026, 11, 16, 10));
	for (const cb of listeners.activeLeaf) cb(leaf);
	await view.refresh();
	window.dispatchEvent(new Event('focus'));
	document.dispatchEvent(new Event('visibilitychange'));
	bringBackInSchedule(view);
	triggerFindShortcut(view);
	await flush();
	expect(process).not.toHaveBeenCalled();
	expect(view.filter).toBeNull();
	expect(contents.get('Tasks.md')).toBe(DUE_LIST);

	const tasksFile = files.get('Tasks.md')!;
	for (const cb of listeners.cache) cb(tasksFile, DUE_LIST, { frontmatter: { princelists: true } });
	for (const cb of listeners.rename) cb(tasksFile, 'OldTasks.md');
	for (const cb of listeners.del) cb(tasksFile);
	for (const cb of listeners.setting) cb();
	await flush();
	expect(view.lists.size).toBe(0);
	expect(view.contentEl.querySelector(`.${OPEN_AS_MARKDOWN_CLASS}`)).toBe(fallbackBtn);
	view.contentEl.querySelector<HTMLButtonElement>('.princelists-group-button')?.click();
	expect(setByList).not.toHaveBeenCalled();

	// Closing (or switching away via Open as Markdown) triggers onUnloadFile; it must not refresh or write.
	await view.onClose();
	await flush();
	expect(process).not.toHaveBeenCalled();
	expect(contents.get('Tasks.md')).toBe(DUE_LIST);
});

test('in-flight file loads, refreshes, renames, deletes, queued ticks, and queued comebacks abort without writing when suspended', async () => {
	const openList = '---\nprincelists: true\n---\n- [ ] Stretch ⏳ 2026-12-15\n';
	const { view, leaf, files, contents, cachedRead, process, setViewState, listeners, flush, openState } = makeHarness({
		'Open.md': openList, 'Tasks.md': DUE_LIST, 'Schedule.md': SCHEDULE_NOTE, 'Plain.md': PLAIN_NOTE,
	});
	await view.onOpen();
	await openState('Schedule.md');
	contents.set('Tasks.md', DUE_LIST);
	view.lists.set('Tasks.md', { text: DUE_LIST, items: [] });
	process.mockClear();

	const openRow = Array.from(view.contentEl.querySelectorAll('.princelists-item')).find((el) => el.textContent?.includes('Stretch'));
	const checkbox = openRow?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null;
	expect(checkbox).not.toBeNull();
	const blocker = deferred();
	void view.enqueue(() => blocker.promise);
	checkbox!.click();
	bringBackInSchedule(view);

	const renameRead = deferred<string>();
	cachedRead.mockImplementationOnce(() => renameRead.promise);
	for (const cb of listeners.rename) cb(files.get('Tasks.md')!, 'OldTasks.md');

	const refreshRead = deferred<string>();
	view.lists.delete('Tasks.md');
	cachedRead.mockImplementationOnce(() => refreshRead.promise);
	const refreshing = view.refresh();

	const plainRead = deferred<string>();
	cachedRead.mockImplementationOnce(() => plainRead.promise);
	view.lists.set('Tasks.md', { text: DUE_LIST, items: [] });
	const loading = view.onLoadFile(files.get('Plain.md')!);
	await Promise.resolve();

	// While Plain.md awaits cachedRead (before refreshes bumps): new-day focus, in-flight refresh, queued work, cache change, delete, and debounced redraw all abort.
	const drawSpy = vi.spyOn(view, 'draw');
	vi.setSystemTime(new Date(2026, 11, 16, 10));
	for (const cb of listeners.activeLeaf) cb(leaf);
	window.dispatchEvent(new Event('focus'));
	refreshRead.resolve(DUE_LIST);
	await refreshing;
	bringBackInSchedule(view);
	blocker.resolve();
	for (const cb of listeners.cache) cb(files.get('Plain.md')!, PLAIN_NOTE, {});
	await flush();
	for (const cb of listeners.del) cb(files.get('Open.md')!);
	view.redrawFiltered();
	expect(drawSpy).not.toHaveBeenCalled();
	expect(view.lists.has('Open.md')).toBe(false);
	expect(process).not.toHaveBeenCalled();
	expect(setViewState).not.toHaveBeenCalled();

	plainRead.resolve(PLAIN_NOTE);
	await loading;
	renameRead.resolve(DUE_LIST);
	await flush();
	expect(view.notASchedule).toBe(true);
	expect(view.lists.size).toBe(0);
	expect(process).not.toHaveBeenCalled();
	expect(contents.get('Open.md')).toBe(openList);
	expect(contents.get('Tasks.md')).toBe(DUE_LIST);
});

test('a real Schedule pane (sidebar and file-backed) brings back due repeating items on open and window return', async () => {
	const sidebar = makeHarness({ 'Tasks.md': DUE_LIST });
	await sidebar.view.onOpen();
	await sidebar.openState();
	expect(sidebar.view.notASchedule).toBe(false);
	expect(sidebar.process).toHaveBeenCalledTimes(1);
	expect(sidebar.contents.get('Tasks.md')).toBe(REOPENED);
	await sidebar.view.onClose();

	const futureList = '---\nprincelists: true\n---\n- [x] Water ✔ 2026-12-15 08:00 🔁 every day ⏳ 2026-12-15\n';
	const note = makeHarness({ 'Tasks.md': futureList, 'Schedule.md': SCHEDULE_NOTE });
	await note.view.onOpen();
	await note.openState('Schedule.md');
	expect(note.process).not.toHaveBeenCalled();

	vi.setSystemTime(new Date(2026, 11, 16, 10));
	window.dispatchEvent(new Event('focus'));
	await note.flush();
	expect(note.process).toHaveBeenCalledTimes(1);
	expect(note.contents.get('Tasks.md')).toBe('---\nprincelists: true\n---\n- [ ] Water 🔁 every day ⏳ 2026-12-16\n');
});

test('recovering from notASchedule, failed reads, and overlapping loads behave safely', async () => {
	const { view, files, contents, cachedRead, process, listeners, flush, openState, pauseNextRead } = makeHarness({
		'Tasks.md': DUE_LIST, 'Plain.md': PLAIN_NOTE, 'Plain2.md': PLAIN_NOTE, 'Schedule.md': SCHEDULE_NOTE,
	});
	await view.onOpen();
	await openState('Plain.md');
	await openState('Plain2.md');
	expect(view.notASchedule).toBe(true);
	expect(process).not.toHaveBeenCalled();

	// Restoring the marker via metadataCache reloads lists and brings back due items.
	contents.set('Plain2.md', SCHEDULE_NOTE);
	for (const cb of listeners.cache) cb(files.get('Plain2.md')!, SCHEDULE_NOTE, { frontmatter: { princelists: 'schedule' } });
	await flush();
	expect(view.notASchedule).toBe(false);
	expect(process).toHaveBeenCalledTimes(1);
	expect(contents.get('Tasks.md')).toBe(REOPENED);

	// Switching via setState from a non-schedule note to a valid Schedule unhides controls and brings back items.
	contents.set('Tasks.md', DUE_LIST);
	process.mockClear();
	await openState('Plain.md');
	await openState('Plain2.md');
	expect(view.notASchedule).toBe(false);
	expect(view.contentEl.querySelector<HTMLButtonElement>('.princelists-group-button')?.hidden).toBe(false);
	expect(process).toHaveBeenCalledTimes(1);

	// Failed cachedRead during setState fails closed so stale lists never write on later focus.
	contents.set('Tasks.md', DUE_LIST);
	view.lists.set('Tasks.md', { text: DUE_LIST, items: [] });
	process.mockClear();
	cachedRead.mockRejectedValueOnce(new Error('read failed'));
	await expect(view.setState({ file: 'Plain.md' }, { history: true })).rejects.toThrow('read failed');
	window.dispatchEvent(new Event('focus'));
	await flush();
	expect(view.notASchedule).toBe(true);
	expect(view.lists.size).toBe(0);
	expect(process).not.toHaveBeenCalled();

	// Direct unload recovers cleanly, and overlapping direct onLoadFile calls still refresh the winning Schedule.
	await view.onUnloadFile(files.get('Plain.md')!);
	await flush();
	expect(view.notASchedule).toBe(false);
	expect(process).toHaveBeenCalledTimes(1);

	await openState('Plain.md');
	contents.set('Tasks.md', DUE_LIST);
	process.mockClear();
	const { started, gate: slowPlain } = pauseNextRead('Plain.md');
	const first = view.onLoadFile(files.get('Plain.md')!);
	await started.promise;
	await view.onLoadFile(files.get('Schedule.md')!);
	slowPlain.resolve(PLAIN_NOTE);
	await first;
	await flush();
	expect(view.notASchedule).toBe(false);
	expect(process).toHaveBeenCalledTimes(1);
	expect(contents.get('Tasks.md')).toBe(REOPENED);
});

test('transient suspension evicts stale lists and superseded read failures still resume the winning Schedule', async () => {
	const openList = '---\nprincelists: true\n---\n- [ ] Stretch ⏳ 2026-12-15\n';
	const updatedOpen = '---\nprincelists: true\n---\n- [ ] Updated stretch ⏳ 2026-12-15\n';
	const { view, files, contents, cachedRead, process, listeners, flush, openState, pauseNextRead } = makeHarness({
		'Open.md': openList, 'Tasks.md': DUE_LIST, 'Schedule1.md': SCHEDULE_NOTE, 'Schedule2.md': SCHEDULE_NOTE, 'Plain.md': PLAIN_NOTE, 'Plain2.md': PLAIN_NOTE,
	});
	await view.onOpen();
	await openState('Schedule1.md');
	contents.set('Tasks.md', DUE_LIST);
	view.lists.set('Tasks.md', { text: DUE_LIST, items: [] });
	process.mockClear();

	// An edit and an in-flight comeback write arriving during a Schedule1 -> Schedule2 load evict stale cache entries so refresh re-reads them.
	const writeStarted = deferred();
	const writeGate = deferred();
	process.mockImplementationOnce(async (file, fn) => {
		writeStarted.resolve();
		await writeGate.promise;
		const after = fn(contents.get(file.path) ?? ''); contents.set(file.path, after); return after;
	});
	bringBackInSchedule(view);
	await writeStarted.promise;
	const schedule2Read = deferred<string>();
	cachedRead.mockImplementationOnce(() => schedule2Read.promise);
	const switching = view.setState({ file: 'Schedule2.md' }, { history: true });
	await Promise.resolve();

	const drawSpy = vi.spyOn(view, 'draw');
	contents.set('Open.md', updatedOpen);
	for (const cb of listeners.cache) cb(files.get('Open.md')!, updatedOpen, { frontmatter: { princelists: true } });
	writeGate.resolve();
	await flush();
	expect(drawSpy).not.toHaveBeenCalled();
	expect(view.lists.has('Open.md')).toBe(false);
	expect(view.lists.has('Tasks.md')).toBe(false);

	schedule2Read.resolve(SCHEDULE_NOTE);
	await switching;
	await flush();
	expect(view.lists.get('Open.md')?.text).toBe(updatedOpen);
	expect(view.contentEl.textContent).toContain('Updated stretch');
	expect(view.lists.get('Tasks.md')?.text).toBe(REOPENED);

	// Superseded rejections (cross-file setState/onLoadFile and same-file ABA) must not clobber or strand the winning Schedule.
	for (const [mode, firstPath] of [['setState', 'Plain2.md'], ['onLoadFile', 'Plain2.md'], ['onLoadFile', 'Schedule2.md']] as const) {
		await openState('Plain.md');
		contents.set('Tasks.md', DUE_LIST);
		process.mockClear();
		const { started, gate } = pauseNextRead(firstPath);
		const first = mode === 'setState' ? view.setState({ file: firstPath }, { history: true }) : view.onLoadFile(files.get(firstPath)!);
		await started.promise;
		await (mode === 'setState' ? view.setState({ file: 'Schedule2.md' }, { history: true }) : view.onLoadFile(files.get('Schedule2.md')!));
		gate.reject(new Error('superseded read failed'));
		await expect(first).rejects.toThrow('superseded read failed');
		await flush();
		expect(view.notASchedule).toBe(false);
		expect(view.contentEl.querySelector<HTMLButtonElement>('.princelists-group-button')?.hidden).toBe(false);
		expect(view.lists.has('Open.md')).toBe(true);
		expect(process).toHaveBeenCalledTimes(1);
		expect(contents.get('Tasks.md')).toBe(REOPENED);
	}

	// Same-file ABA: a stale Schedule resolution cannot re-enable a non-Schedule fallback or trigger comebacks.
	contents.set('Tasks.md', DUE_LIST);
	process.mockClear();
	const { started, gate } = pauseNextRead('Plain2.md');
	const stale = view.onLoadFile(files.get('Plain2.md')!);
	await started.promise;
	await view.onLoadFile(files.get('Plain2.md')!);
	gate.resolve(SCHEDULE_NOTE);
	await stale;
	await flush();
	expect(view.notASchedule).toBe(true);
	expect(view.lists.size).toBe(0);
	expect(process).not.toHaveBeenCalled();
	expect(contents.get('Tasks.md')).toBe(DUE_LIST);
});
