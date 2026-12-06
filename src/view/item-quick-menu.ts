import type { Menu } from 'obsidian';
import { timelessItemRow } from '../core/display';
import type { TrackedLine } from '../core/editing';
import type { Line } from '../core/lines';
import type { ItemBlock } from '../core/parse';
import { setStar } from '../core/star';
import { moveWhen, reminderOf, setReminder } from '../core/reminder';
import { dayAfter, dayOf } from '../core/when';
import { openCard } from './card';
import type { CardHost } from './card-host';
import { openRepeatPopover } from './card-repeat';
import { revealCardTools } from './card-tools';
import { openDateSelector } from './date-selector';
import { queueLineEdit, queueRemoveWhen } from './line-edit';
import type { PrinceListView } from './list-view';
import { atLine } from './menu-anchor';
import { openRowTags } from './row-tags';
import { queueTickAt } from './tick';

// What the item's card does, from its row's right-click menu: tick, tags, star, the date and the repeat. Each entry
// says what the item holds when the menu opens, and does just that.
export function itemQuickMenu(
	view: CardHost,
	item: ItemBlock,
	row: HTMLElement,
	anchor: TrackedLine,
	menu: Menu,
	onTag: (line: number) => void = (line) => openRowTags(view as PrinceListView, line),
): void {
	const text = (view.lines()[item.titleLine] as Line).text;
	const { done, starred, when } = timelessItemRow(text, item.titleLine);
	const setDay = (day: () => string) => atLine(anchor, (line) => queueLineEdit(view, line, (text) => moveWhen(text, day())));
	menu.addItem((entry) =>
		entry
			.setTitle(done ? 'Untick' : 'Tick')
			.setIcon(done ? 'square' : 'check')
			.onClick(atLine(anchor, (line) => queueTickAt(view, line, row, !done))),
	);
	menu.addItem((entry) => entry.setTitle('Tag…').setIcon('tag').onClick(atLine(anchor, onTag)));
	addStarEntry(view, anchor, menu, starred);
	menu.addSeparator();
	menu.addItem((entry) => entry.setTitle('Set date to today').setIcon('calendar-check').onClick(setDay(() => dayOf(new Date()))));
	menu.addItem((entry) => entry.setTitle('Set date to tomorrow').setIcon('calendar-plus').onClick(setDay(() => dayAfter(new Date()))));
	menu.addItem((entry) => entry.setTitle('Set date…').setIcon('calendar').onClick(atLine(anchor, (line) => dateSelector(view, line))));
	if (when !== null) menu.addItem((entry) => entry.setTitle('Remove date').setIcon('calendar-x').onClick(atLine(anchor, (line) => queueRemoveWhen(view, line))));
	if (reminderOf(text) !== null) menu.addItem((entry) => entry.setTitle('Remove time').setIcon('bell-off').onClick(atLine(anchor, (line) => queueLineEdit(view, line, (text) => setReminder(text, null)))));
	menu.addItem((entry) => entry.setTitle('Repeat…').setIcon('repeat').onClick(atLine(anchor, (line) => repeatPopover(view, line))));
	menu.addSeparator();
}

/** Add star or Remove star, as the item holds `starred` when the menu opens. */
function addStarEntry(view: CardHost, anchor: TrackedLine, menu: Menu, starred: boolean): void {
	menu.addItem((entry) =>
		entry
			.setTitle(starred ? 'Remove star' : 'Add star')
			.setIcon(starred ? 'star-off' : 'star')
			.onClick(atLine(anchor, (line) => queueLineEdit(view, line, (text) => setStar(text, !starred)))),
	);
}

// The item's card opens with its repeat popover open. Long notes can put the card's buttons out of
// sight, and the popover floats against them, so they're brought into view first.
function repeatPopover(view: CardHost, line: number): void {
	openCard(view, line);
	revealCardTools(view, () => openRepeatPopover(view));
}

// The item's card opens with its date selector open, its buttons in view first, as for Repeat….
function dateSelector(view: CardHost, line: number): void {
	openCard(view, line);
	revealCardTools(view, () => openDateSelector(view));
}
