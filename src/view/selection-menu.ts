import type { Menu } from 'obsidian';
import { NEW_ITEM_ICON } from '../constants';
import { groupCount } from '../core/group-actions';
import { planGroupDuplicate, planTextDuplicate } from '../core/duplicate';
import { countPhrase, groupState, planGroupDelete, planGroupLineEdit, planGroupRemoveDate, planGroupTick, type PlannedGroupChange } from '../core/group-edits';
import { changeMessage, groupEntries, placesBelow, type EntryGroup, type GroupChange, type GroupEntry, type PlacesBelow } from '../core/group-menu';
import { setStar } from '../core/star';
import { moveWhen, setReminder } from '../core/reminder';
import { dayAfter, dayOf } from '../core/when';
import { contentStartLine } from '../obsidian/marker';
import { hasOtherLists, openMoveToList } from '../obsidian/move-to-list';
import { COPY_ICON, copyItems, CUT_ICON, cutItems, DUPLICATE_ICON, MOVE_HEADING_ICON, MOVE_LIST_ICON, PASTE_ICON, pasteAt } from './clipboard-actions';
import { queueGroupAction } from './group-write';
import { onMenuHide } from './menu-anchor';
import { queueGroupMove, shownRows } from './move';
import { clearSelection } from './select';
import { openSelectionDate } from './selection-date';
import { openMoveMenu, openSelectionTags } from './selection-bar';
import type { SelectionHost } from './selection-host';
import { SHARE_ICON, shareSelection } from './share-actions';
import { TEXT_ICON } from './text-editor';

type GroupPlan = (text: string, contentStart: number, rows: readonly number[]) => PlannedGroupChange | null;

/**
 * Adds the selection's entries to `menu`, each shown only while it would change something (the
 * design's "The actions"), or only `only`'s group of them. Each entry acts on the rows selected when
 * it is chosen.
 */
export function addGroupEntries(
	view: SelectionHost,
	menu: Menu,
	only?: EntryGroup,
	onDeferFocus?: (register: (cb: () => void) => void) => void,
): void {
	const text = view.text;
	const contentStart = contentStartLine(text);
	const state = groupState(text, contentStart, view.selection.lines());
	const otherLists = hasOtherLists(view.app, view.file?.path ?? null);
	let previous: string | null = null;
	for (const entry of groupEntries(state, listHasHeadings(view), only, otherLists)) {
		const part = PARTS[entry];
		if (previous !== null && part !== previous) menu.addSeparator();
		previous = part;
		if (entry === 'delete') {
			menu.addItem((item) =>
				item
					.setTitle(`Delete ${countPhrase(state.items, state.headings)}`)
					.setIcon('trash-2')
					.onClick(() => deleteSelection(view)),
			);
		} else {
			const { title, icon } = ENTRY_LOOKS[entry];
			menu.addItem((item) =>
				item.setTitle(title).setIcon(icon).onClick(() => {
					// After the menu hides, so the focus it gives back doesn't leave the popover or menu it opens.
					if (entry === 'tag') onMenuHide(menu, () => openSelectionTags(view));
					else if (entry === 'move') onMenuHide(menu, () => openMoveMenu(view));
					else if (entry === 'moveList') {
						let onFinish: (() => void) | undefined;
						onDeferFocus?.((cb) => {
							onFinish = cb;
						});
						onMenuHide(menu, () => openMoveToList(view, view.selection.lines(), { clearSelection: true, onFinish }));
					} else if (entry === 'cut') {
						let onFinish: (() => void) | undefined;
						onDeferFocus?.((cb) => {
							onFinish = cb;
						});
						void cutItems(view, view.selection.lines(), { clearSelection: true, onFinish });
					}
					else act(view, entry);
				}),
			);
		}
	}
}

/** Whether the view's list has a heading, which Move to heading… needs. */
export function listHasHeadings(view: SelectionHost): boolean {
	return view.parse().model.sections.some((section) => section.headingLine !== null);
}

/** Moves the selected rows to the end of the section under `headingLine`, or of the part before the first heading for null. */
export function moveSelectionTo(view: SelectionHost, headingLine: number | null): void {
	const rows = view.selection.lines();
	if (rows.length === 0) return;
	const { items, headings } = groupCount(view.text, contentStartLine(view.text), rows);
	queueGroupMove(view, rows, { endOf: headingLine }, `${countPhrase(items, headings)} moved.`);
}

/** Copies the items on `rows`, each right below its own, in one write, with an Undo message. */
export function duplicateItems(view: SelectionHost, rows: readonly number[]): void {
	if (rows.length > 0) queueGroupAction(view, rows, planGroupDuplicate, (written) => `${countPhrase(written.copied, 0)} duplicated.`);
}

/** Copies the text that starts on `start` right below itself, with an Undo message. */
export function duplicateText(view: SelectionHost, start: number): void {
	queueGroupAction(view, [start], (text, contentStart, [at]) => (at === undefined ? null : planTextDuplicate(text, contentStart, at)), () => 'Text duplicated.');
}

/** Ticks all selected items if any is unticked, otherwise unticks all. */
export function toggleSelectionTick(view: SelectionHost): void {
	const rows = view.selection.lines();
	if (rows.length === 0) return;
	const state = groupState(view.text, contentStartLine(view.text), rows);
	if (state.anyUnticked) act(view, 'tick');
	else if (state.anyTicked) act(view, 'untick');
}

/** Deletes the selected items and headings in one write, with an Undo message, and ends the selection. */
export function deleteSelection(view: SelectionHost): void {
	const rows = view.selection.lines();
	if (rows.length === 0) return;
	const { items, headings } = groupState(view.text, contentStartLine(view.text), rows);
	const message = `${countPhrase(items, headings)} deleted.`;
	queueGroupAction(view, rows, planGroupDelete, () => message);
	clearSelection(view);
}

// Where the menu puts a separator: between these parts.
const PARTS: Record<GroupEntry, string> = {
	move: 'move',
	moveList: 'move',
	tick: 'mark',
	untick: 'mark',
	tag: 'mark',
	addStar: 'mark',
	removeStar: 'mark',
	today: 'date',
	tomorrow: 'date',
	pickDate: 'date',
	removeDate: 'date',
	removeTime: 'date',
	newItem: 'new',
	newText: 'new',
	newHeading: 'new',
	cut: 'clip',
	copy: 'clip',
	paste: 'clip',
	duplicate: 'clip',
	share: 'clip',
	delete: 'delete',
};

const ENTRY_LOOKS: Record<Exclude<GroupEntry, 'delete'>, { title: string; icon: string }> = {
	move: { title: 'Move to heading…', icon: MOVE_HEADING_ICON },
	moveList: { title: 'Move to list…', icon: MOVE_LIST_ICON },
	tick: { title: 'Tick', icon: 'check' },
	untick: { title: 'Untick', icon: 'square' },
	tag: { title: 'Tag…', icon: 'tag' },
	addStar: { title: 'Add star', icon: 'star' },
	removeStar: { title: 'Remove star', icon: 'star-off' },
	today: { title: 'Set date to today', icon: 'calendar-check' },
	tomorrow: { title: 'Set date to tomorrow', icon: 'calendar-plus' },
	pickDate: { title: 'Set date…', icon: 'calendar' },
	removeDate: { title: 'Remove date', icon: 'calendar-x' },
	removeTime: { title: 'Remove time', icon: 'bell-off' },
	newItem: { title: 'New item below', icon: NEW_ITEM_ICON },
	newText: { title: 'New text below', icon: TEXT_ICON },
	newHeading: { title: 'New heading below', icon: 'heading' },
	cut: { title: 'Cut', icon: CUT_ICON },
	copy: { title: 'Copy', icon: COPY_ICON },
	paste: { title: 'Paste below', icon: PASTE_ICON },
	duplicate: { title: 'Duplicate', icon: DUPLICATE_ICON },
	share: { title: 'Share', icon: SHARE_ICON },
};

function act(view: SelectionHost, entry: Exclude<GroupEntry, 'delete' | 'tag' | 'move' | 'moveList' | 'cut'>): void {
	switch (entry) {
		case 'tick':
			return changeSelection(view, 'tick', (text, start, rows) => planGroupTick(text, start, rows, true, new Date()));
		case 'untick':
			return changeSelection(view, 'untick', (text, start, rows) => planGroupTick(text, start, rows, false, new Date()));
		case 'addStar':
			return changeSelection(view, 'addStar', lineEdit((line) => setStar(line, true)));
		case 'removeStar':
			return changeSelection(view, 'removeStar', lineEdit((line) => setStar(line, false)));
		case 'today':
			return changeSelection(view, 'setDate', lineEdit((line) => moveWhen(line, dayOf(new Date()))));
		case 'tomorrow':
			return changeSelection(view, 'setDate', lineEdit((line) => moveWhen(line, dayAfter(new Date()))));
		case 'pickDate':
			return openSelectionDate(view);
		case 'removeDate':
			return changeSelection(view, 'removeDate', planGroupRemoveDate);
		case 'removeTime':
			return changeSelection(view, 'removeTime', lineEdit((line) => setReminder(line, null)));
		case 'newItem':
			return addBelowSelection(view, (places) => view.addItemAt(places.item));
		case 'newText':
			return addBelowSelection(view, (places) => view.openNewTextAt(places.text));
		case 'newHeading':
			return addBelowSelection(view, (places) => view.addHeadingAt(places.heading));
		case 'copy':
			void copyItems(view, view.selection.lines());
			return;
		case 'paste': {
			const places = placesBelow(shownRows(view.selectionRowsEl), view.selection.lines());
			if (places) void pasteAt(view, places.item, { clearSelection: true });
			return;
		}
		case 'duplicate':
			return duplicateItems(view, view.selection.lines());
		case 'share':
			void shareSelection(view);
			return;
	}
}

// Ends the selection, then adds under its last row in list order (core's placesBelow).
function addBelowSelection(view: SelectionHost, add: (places: PlacesBelow) => void): void {
	const places = placesBelow(shownRows(view.selectionRowsEl), view.selection.lines());
	clearSelection(view);
	if (places) add(places);
}

function lineEdit(change: (line: string) => string): GroupPlan {
	return (text, start, rows) => planGroupLineEdit(text, start, rows, change);
}

function changeSelection(view: SelectionHost, change: GroupChange, plan: GroupPlan): void {
	const rows = view.selection.lines();
	if (rows.length > 0) queueGroupAction(view, rows, plan, (written) => changeMessage(change, written));
}
