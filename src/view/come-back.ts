import { comeBackEdit, planComeBacks } from '../core/come-back';
import { editListFile } from '../obsidian/file-edit';
import { contentStartLine, isListText } from '../obsidian/marker';
import type { PrinceListView } from './list-view';
import { listRead } from './schedule-lists';
import type { ScheduleView } from './schedule-view';
import { enqueueAt, writeAction } from './write';

// The text each list view's last comeback failed to write on: a failed write isn't tried again (step one's
// design, "Saving"), though the view reads the file again and redraws after it.
const failedOn = new WeakMap<PrinceListView, string>();

// Writes every due repeating item in the view's list back open, hidden ones included (spec,
// "Coming back"). It runs at each redraw, so it queues nothing while none is due, and nothing for a
// view out of sight, such as a background tab. Another view of the list that wrote first refuses it
// with no notice: the next redraw tries again.
export function bringBackInList(view: PrinceListView): void {
	if (!view.containerEl.isShown() || !comeBacks(view, view.text, new Date())) return;
	enqueueAt(view, null, async () => {
		const text = view.text;
		const now = new Date();
		const planned = comeBacks(view, text, now);
		if (!planned) return;
		const result = await writeAction(view, planned.next, text, null, comeBackEdit(view.editing.selected, now));
		if (result === 'failed') failedOn.set(view, text);
		if (result !== 'written') return;
		// Nobody typed it, and a step recorded before it may no longer apply.
		view.editing.history.clear();
		view.render();
	});
}

function comeBacks(view: PrinceListView, text: string, now: Date): { next: string } | null {
	if (!isListText(text) || failedOn.get(view) === text) return null;
	return planComeBacks(text, contentStartLine(text), now);
}

// Writes every due repeating item in the lists the Schedule read back open, hidden ones included (spec,
// "Coming back"): only when the Schedule opens or gets focus or Obsidian returns to the screen, never
// when a list changes, and never while it is out of sight. A list that changed since it was read
// refuses it with no notice.
export function bringBackInSchedule(view: ScheduleView): void {
	if (view.isScheduleSuspended() || !view.containerEl.isShown()) return;
	void view.enqueue(async () => {
		for (const path of [...view.lists.keys()]) {
			if (view.isScheduleSuspended() || !view.containerEl.isShown()) return;
			const list = view.lists.get(path);
			const file = view.app.vault.getFileByPath(path);
			if (!list || !file || view.comeBackFailedOn.get(path) === list.text) continue;
			const planned = planComeBacks(list.text, contentStartLine(list.text), new Date());
			if (!planned) continue;
			const result = await editListFile(view.app, file, list.text, planned.next, null);
			if (view.isScheduleSuspended()) {
				if (result === 'written') view.lists.delete(path);
				return;
			}
			if (result === 'failed') view.comeBackFailedOn.set(path, list.text);
			if (result === 'written') listRead(view, file, planned.next);
		}
	});
}
