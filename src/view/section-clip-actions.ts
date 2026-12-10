import { Notice } from 'obsidian';
import { splitLines } from '../core/lines';
import { parseList } from '../core/parse';
import { extractSectionText, planSectionDelete, planSectionDuplicate } from '../core/section-actions';
import { contentStartLine, isListText } from '../obsidian/marker';
import { closeCard } from './card';
import { queueGroupAction } from './group-write';
import type { SelectionHost } from './selection-host';
import { CHANGED_ELSEWHERE_NOTICE, enqueueAt, SAVE_FAILED_NOTICE, writePlanned } from './write';

async function writeClipboard(view: SelectionHost, text: string): Promise<boolean> {
	try {
		await view.contentEl.win.navigator.clipboard.writeText(text);
		return true;
	} catch (error) {
		console.error(error);
		new Notice("Couldn't copy to the clipboard.");
		return false;
	}
}

async function safeSave(view: SelectionHost): Promise<boolean> {
	try {
		await view.save();
		return true;
	} catch (error) {
		console.error(error);
		new Notice(SAVE_FAILED_NOTICE);
		return false;
	}
}

function isCardInSection(view: SelectionHost, headingLine: number): boolean {
	if (!view.card || view.selected === null) return false;
	const lines = splitLines(view.text);
	const section = parseList(lines, contentStartLine(view.text)).sections.find((s) => s.headingLine === headingLine);
	return Boolean(section && view.selected >= headingLine && view.selected < section.endLine);
}

/** Copies the whole section starting at `headingLine` as raw Markdown to the clipboard. */
export async function copySection(view: SelectionHost, headingLine: number): Promise<boolean> {
	const file = view.file;
	if (!file || !isListText(view.text)) return false;
	const tracked = view.editing.track(headingLine);
	try {
		if (tracked.line !== null && isCardInSection(view, tracked.line)) {
			if (!(await safeSave(view))) return false;
			if (view.viewClosed || view.file !== file) return false;
		}
		if (tracked.line === null) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return false;
		}
		const text = extractSectionText(view.text, contentStartLine(view.text), tracked.line);
		if (text === null) return false;
		if (!(await writeClipboard(view, text))) return false;
		new Notice('Section copied.');
		return true;
	} finally {
		view.editing.untrack(tracked);
	}
}

/** Copies the whole section at `headingLine` first; only if clipboard write succeeds, deletes it with Undo. */
export async function cutSection(
	view: SelectionHost,
	headingLine: number,
	options: { onCut?: () => void; onFinish?: () => void } = {},
): Promise<void> {
	const file = view.file;
	if (!file || !isListText(view.text)) {
		options.onFinish?.();
		return;
	}
	const tracked = view.editing.track(headingLine);
	let queued = false;
	try {
		if (tracked.line !== null && isCardInSection(view, tracked.line)) {
			if (!(await safeSave(view))) return;
			if (view.viewClosed || view.file !== file) return;
		}
		if (tracked.line === null) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		const sourceBefore = view.text;
		const text = extractSectionText(sourceBefore, contentStartLine(sourceBefore), tracked.line);
		if (text === null) return;
		if (!(await writeClipboard(view, text))) return;
		if (view.viewClosed || view.file !== file) return;
		if (tracked.line === null || view.text !== sourceBefore) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		if (isCardInSection(view, tracked.line)) closeCard(view);
		queued = true;
		queueGroupAction(
			view,
			[tracked.line],
			(src, contentStart, [at]) => (at === undefined ? null : planSectionDelete(src, contentStart, at)),
			() => 'Section cut.',
			null,
			undefined,
			options.onCut,
		);
		if (options.onFinish) {
			const onFinish = options.onFinish;
			void view.enqueue(() => {
				onFinish();
				return Promise.resolve();
			});
		}
	} finally {
		view.editing.untrack(tracked);
		if (!queued) options.onFinish?.();
	}
}

/** Duplicates the whole section at `headingLine` right below itself in one guarded write with Undo. */
export function duplicateSection(
	view: SelectionHost,
	headingLine: number,
	options: { onDuplicated?: (newHeadingLine: number) => void } = {},
): void {
	const file = view.file;
	if (!file || !isListText(view.text)) return;
	enqueueAt(view, headingLine, async (pending) => {
		if (view.viewClosed || view.file !== file || pending?.line == null) return;
		if (isCardInSection(view, pending.line)) {
			if (!(await safeSave(view))) return;
			if (view.viewClosed || view.file !== file || pending.line == null) return;
		}
		let before = '';
		let newHeadingLine = 0;
		const written = await writePlanned(view, (text) => {
			before = text;
			if (pending.line == null) return null;
			const planned = planSectionDuplicate(text, contentStartLine(text), pending.line);
			if (!planned) return null;
			newHeadingLine = planned.headingLine;
			return planned;
		});
		if (!written || view.viewClosed || view.file !== file) return;
		view.render();
		view.offerGroupUndo('Section duplicated.', before, written.next, written.edit);
		options.onDuplicated?.(newHeadingLine);
	});
}
