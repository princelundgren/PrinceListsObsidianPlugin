import { commonTime, commonWhen, planGroupLineEdit } from '../core/group-edits';
import { changeMessage, type GroupChange } from '../core/group-menu';
import { moveWhen, setReminder, setTime } from '../core/reminder';
import { dayOf, whenOf } from '../core/when';
import { contentStartLine } from '../obsidian/marker';
import { DateModal } from './date-modal';
import { queueGroupAction } from './group-write';
import type { SelectionHost } from './selection-host';

const openModals = new WeakMap<SelectionHost, DateModal>();

/**
 * Opens the selection's "Set date", which sets a date or a time on every selected item, each in one
 * write that Undo takes back, and stays open.
 */
export function openSelectionDate(view: SelectionHost): void {
	const defaultTime = () => view.overdueLook.style.defaultReminderTime;
	const read = <T>(each: (text: string, contentStart: number, rows: readonly number[]) => T): T =>
		each(view.text, contentStartLine(view.text), view.selection.lines());
	const modal = new DateModal(
		view.app,
		{
			when: () => read(commonWhen),
			time: () => read((text, start, rows) => commonTime(text, start, rows, defaultTime())),
			setDay: (day) => writeSelection(view, 'setDate', (line) => moveWhen(line, day)),
			addTime: () => writeSelection(view, 'setTime', (line) => setTime(dated(line), defaultTime())),
			setTime: (time) => writeSelection(view, 'setTime', (line) => setTime(dated(line), time)),
			removeTime: () => writeSelection(view, 'removeTime', (line) => setReminder(line, null)),
		},
		() => {
			if (openModals.get(view) === modal) openModals.delete(view);
			view.activeModals?.delete(modal);
			if (view.openModals !== undefined) view.openModals = Math.max(0, view.openModals - 1);
		},
	);
	openModals.set(view, modal);
	view.activeModals?.add(modal);
	if (view.openModals !== undefined) view.openModals++;
	modal.open();
}

/** Shows the selected items as they now read in an open "Set date", which closes once nothing is selected. */
export function refreshSelectionDate(view: SelectionHost): void {
	const modal = openModals.get(view);
	if (!modal) return;
	if (view.selecting) modal.refresh();
	else modal.close();
}

/** Closes an open "Set date", as the view closes. */
export function closeSelectionDate(view: SelectionHost): void {
	openModals.get(view)?.close();
}

// A time goes on the item's date, and on today for an item with none, as Add time does on one item.
function dated(line: string): string {
	return whenOf(line) === null ? moveWhen(line, dayOf(new Date())) : line;
}

function writeSelection(view: SelectionHost, change: GroupChange, edit: (line: string) => string): void {
	const rows = view.selection.lines();
	if (rows.length === 0) return;
	queueGroupAction(
		view,
		rows,
		(text, start, lines) => planGroupLineEdit(text, start, lines, edit),
		(written) => changeMessage(change, written),
	);
}
