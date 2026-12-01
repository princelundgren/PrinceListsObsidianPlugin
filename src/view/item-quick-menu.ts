import type { Menu } from 'obsidian';
import { timelessItemRow } from '../core/display';
import type { TrackedLine } from '../core/editing';
import type { Line } from '../core/lines';
import type { ItemBlock } from '../core/parse';
import { setStar } from '../core/star';
import { moveWhen, reminderOf, setReminder } from '../core/reminder';
import { dayAfter, dayOf } from '../core/when';
import { openCard } from './card';
import { openRepeatPopover } from './card-repeat';
import { openTagPopover } from './card-tags';
import { revealCardTools } from './card-tools';
import { whenClick, WHEN_INPUT_CLASS } from './card-when';
import { queueLineEdit, queueRemoveWhen } from './line-edit';
import type { PrinceListView } from './list-view';
import { atLine } from './menu-anchor';
import { queueTickAt } from './tick';

// What the item's card does, from its row's right-click menu: tick, tags, star, the date and the repeat. Each entry
// says what the item holds when the menu opens, and does just that.
export function itemQuickMenu(view: PrinceListView, item: ItemBlock, row: HTMLElement, anchor: TrackedLine, menu: Menu): void {
	const { done, starred, when } = timelessItemRow((view.lines()[item.titleLine] as Line).text, item.titleLine);
	const setDay = (day: () => string) => atLine(anchor, (line) => queueLineEdit(view, line, (text) => moveWhen(text, day())));
	menu.addItem((entry) =>
		entry
			.setTitle(done ? 'Untick' : 'Tick')
			.setIcon(done ? 'square' : 'check')
			.onClick(atLine(anchor, (line) => queueTickAt(view, line, row, !done))),
	);
	menu.addItem((entry) => entry.setTitle('Tag…').setIcon('tag').onClick(atLine(anchor, (line) => tagPopover(view, line))));
	addStarEntry(view, anchor, menu, starred);
	menu.addSeparator();
	menu.addItem((entry) => entry.setTitle('Set date to today').setIcon('calendar-check').onClick(setDay(() => dayOf(new Date()))));
	menu.addItem((entry) => entry.setTitle('Set date to tomorrow').setIcon('calendar-plus').onClick(setDay(() => dayAfter(new Date()))));
	menu.addItem((entry) => entry.setTitle('Set date…').setIcon('calendar').onClick(atLine(anchor, (line) => pickDate(view, line))));
	if (when !== null) menu.addItem((entry) => entry.setTitle('Remove date').setIcon('calendar-x').onClick(atLine(anchor, (line) => queueRemoveWhen(view, line))));
	if (reminderOf((view.lines()[item.titleLine] as Line).text) !== null) menu.addItem((entry) => entry.setTitle('Remove time').setIcon('bell-off').onClick(atLine(anchor, (line) => queueLineEdit(view, line, (text) => setReminder(text, null)))));
	menu.addItem((entry) => entry.setTitle('Repeat…').setIcon('repeat').onClick(atLine(anchor, (line) => repeatPopover(view, line))));
	menu.addSeparator();
}

/** Add star or Remove star, as the item holds `starred` when the menu opens. */
function addStarEntry(view: PrinceListView, anchor: TrackedLine, menu: Menu, starred: boolean): void {
	menu.addItem((entry) =>
		entry
			.setTitle(starred ? 'Remove star' : 'Add star')
			.setIcon(starred ? 'star-off' : 'star')
			.onClick(atLine(anchor, (line) => queueLineEdit(view, line, (text) => setStar(text, !starred)))),
	);
}

// The item's card opens with its tag popover open. Long notes can put the card's buttons out of
// sight, and the popover floats against them, so they're brought into view first.
function tagPopover(view: PrinceListView, line: number): void {
	openCard(view, line);
	revealCardTools(view, () => openTagPopover(view));
}

// The item's card opens with its repeat popover open, its buttons in view first, as for Tag….
function repeatPopover(view: PrinceListView, line: number): void {
	openCard(view, line);
	revealCardTools(view, () => openRepeatPopover(view));
}

// The item's card opens with the platform's date picker, which sets the date as the card's own
// does. The picker needs a recent user action, which a native menu's click may not count as, and
// without one the card's date button opens it.
function pickDate(view: PrinceListView, line: number): void {
	openCard(view, line);
	// The picker opens at the date button, so the button is in view first.
	revealCardTools(view, () => {
		const input = view.card?.el.querySelector<HTMLInputElement>(`.${WHEN_INPUT_CLASS}`);
		if (input?.win.navigator.userActivation.isActive) whenClick(input);
	});
}
