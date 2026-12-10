import { Notice } from 'obsidian';
import type { PlannedGroupEdit } from '../core/group-actions';
import { planGroupTick } from '../core/group-edits';
import { changeMessage } from '../core/group-menu';
import { contentStartLine } from '../obsidian/marker';
import { expandLanded } from './collapse';
import { showUndoNotice } from './delete';
import type { PrinceListView } from './list-view';
import type { SelectionHost } from './selection-host';
import { undoNow } from './undo';
import { CHANGED_ELSEWHERE_NOTICE, writePlanned } from './write';

// Shows `message` with an Undo button that takes the list's last edit back, as Cmd+Z does, while that
// edit is still the action's: the list holds `after`, the text the action left, and Cmd+Z would bring
// back `before`. It does nothing once the list holds `before` again, as after Cmd+Z, and on any other
// change, a later edit that left the same text included, says it can't be undone. The check and the
// undo run in one slot of the view's write queue, so a write queued before the click lands first.
export function offerGroupUndo(view: PrinceListView, message: string, before: string, after: string): void {
	const file = view.file;
	showUndoNotice(message, () =>
		void view.enqueue(async () => {
			const sameFile = !view.viewClosed && view.file === file;
			if (sameFile && view.text === before) return;
			if (sameFile && view.text === after && view.editing.history.undo(after)?.next === before) await undoNow(view);
			else new Notice("This list changed since then, so it can't be undone.");
		}),
	);
}

/**
 * Runs an action on several rows on the view's write queue, as one write. `rows` follow the view's
 * own edits and outside changes while it waits, and `plan` gets them at their lines then; a row that
 * went writes nothing and says so. After a write the collapsed section headed on `opens`, which follows
 * the edits too, opens, and the view draws it and offers `message(written)` with an Undo button.
 */
export function queueGroupAction<T extends PlannedGroupEdit>(
	view: SelectionHost,
	rows: readonly number[],
	plan: (text: string, contentStart: number, rows: readonly number[]) => T | null,
	message: (written: T) => string,
	opens: number | null = null,
	onWritten?: () => void,
	onAfterRender?: () => void,
): void {
	const file = view.file;
	if (!file) return;
	const tracked = rows.map((line) => view.editing.track(line));
	const landing = opens === null ? null : view.editing.track(opens);
	const linesNow = () => {
		const lines = tracked.map((row) => row.line);
		return lines.includes(null) ? null : (lines as number[]);
	};
	void view.enqueue(async () => {
		try {
			if (view.viewClosed || view.file !== file) return;
			if (!linesNow()) {
				new Notice(CHANGED_ELSEWHERE_NOTICE);
				return;
			}
			// The text the written plan was made from: a rerun after typing plans again.
			let before = view.text;
			const written = await writePlanned(view, (text) => {
				before = text;
				const lines = linesNow();
				return lines && plan(text, contentStartLine(text), lines);
			});
			if (!written || view.viewClosed || view.file !== file) return;
			expandLanded(view, landing);
			onWritten?.();
			// Obsidian's echo of the write returns early in setViewData, so the view draws the change.
			view.render();
			onAfterRender?.();
			view.offerGroupUndo(message(written), before, written.next, written.edit);
		} finally {
			for (const row of tracked) view.editing.untrack(row);
			if (landing) view.editing.untrack(landing);
		}
	});
}

/** Ticks or unticks every selected item in one write, with the same Undo message as the menu's Tick and Untick. */
export function tickSelection(view: SelectionHost, done: boolean): void {
	const rows = view.selection.lines();
	if (rows.length === 0) return;
	const change = done ? 'tick' : 'untick';
	queueGroupAction(
		view,
		rows,
		(text, start, lines) => planGroupTick(text, start, lines, done, new Date()),
		(written) => changeMessage(change, written),
	);
}
