import { Notice, type Menu } from 'obsidian';
import { NEW_ITEM_ICON, SCHEDULE_ICON } from '../constants';
import { collapseChoices } from '../core/collapsed';
import type { TrackedLine } from '../core/editing';
import { endOfSection, itemPlaceLine, sectionLastLine } from '../core/list-actions';
import type { ListModel, Section } from '../core/parse';
import { placeAnchor, placeOn, textEndOfSection } from '../core/text-actions';
import { contentStartLine } from '../obsidian/marker';
import { openSchedule } from '../obsidian/open-schedule';
import { editInMarkdown } from '../obsidian/switch';
import { addItem, followPlace } from './add-button';
import { PASTE_ICON, pasteAt } from './clipboard-actions';
import { deleteHeadingAt } from './delete';
import { addStarredOnlyItem, toggleStarredOnly } from './filter';
import { addHeading, openHeadingField } from './heading-field';
import { openHeadingTags } from './heading-tags';
import type { PrinceListView } from './list-view';
import { openListTags } from './list-tags';
import { atLine, trackWhileShown } from './menu-anchor';
import { selectRow } from './select';
import { SHARE_ICON, shareList, shareSection } from './share-actions';
import { openNewText, TEXT_ICON } from './text-editor';
import { enqueueAt, SAVE_FAILED_NOTICE } from './write';

// The heading actions, from a right-click on desktop and a tap on mobile.
export function headingMenu(view: PrinceListView, model: ListModel, section: Section, menu: Menu): void {
	if (section.headingLine === null) return;
	const anchor = trackWhileShown(view, section.headingLine, menu);
	addSelectEntry(view, anchor, menu);
	menu.addItem((entry) =>
		entry
			.setTitle('New item')
			.setIcon(NEW_ITEM_ICON)
			.onClick(atLine(anchor, (line) => addItem(view, { firstUnder: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('New text')
			.setIcon(TEXT_ICON)
			.onClick(atLine(anchor, (line) => openNewText(view, { underHeading: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('New heading below')
			.setIcon('heading')
			.onClick(atLine(anchor, (line) => addHeading(view, { afterSection: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Paste')
			.setIcon(PASTE_ICON)
			.onClick(atLine(anchor, (line) => void pasteAt(view, { firstUnder: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Share section')
			.setIcon(SHARE_ICON)
			.onClick(atLine(anchor, (line) => void shareSection(view, line))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Rename heading')
			.setIcon('pencil')
			.onClick(atLine(anchor, (line) => openHeadingField(view, line))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Tag…')
			.setIcon('tag')
			.onClick(atLine(anchor, (line) => openHeadingTags(view, line))),
	);
	menu.addSeparator();
	menu.addItem((entry) =>
		entry
			.setTitle('Edit in Markdown')
			.setIcon('file-text')
			.onClick(atLine(anchor, (line) => editItemInMarkdown(view, line))),
	);
	addCollapseAllEntries(view, model, menu);
	menu.addSeparator();
	menu.addItem((entry) =>
		entry
			.setTitle('Delete heading')
			.setIcon('trash-2')
			.onClick(atLine(anchor, (line) => deleteHeadingAt(view, line))),
	);
}

// The list's own actions, from a right-click on its background on desktop. New item, New text and New
// heading go at the end of the section clicked in (spec, "Right-click menus").
export function listMenu(view: PrinceListView, model: ListModel, section: Section, menu: Menu): void {
	const itemPlace = endOfSection(section);
	const itemLine = itemPlaceLine(itemPlace);
	const itemAnchor = itemLine === null ? null : trackWhileShown(view, itemLine, menu);
	const headingAnchor = section.headingLine === null ? null : trackWhileShown(view, section.headingLine, menu);
	const lastLine = trackWhileShown(view, sectionLastLine(view.lines(), section, contentStartLine(view.text)), menu);
	menu.addItem((entry) =>
		entry
			.setTitle('New item')
			.setIcon(NEW_ITEM_ICON)
			.onClick(atAnchor(itemAnchor, (line) => {
				const place = followPlace(itemPlace, line);
				if (place) addItem(view, place);
			})),
	);
	const textPlace = textEndOfSection(model, section);
	if (textPlace) {
		const textAnchor = trackWhileShown(view, placeAnchor(textPlace), menu);
		menu.addItem((entry) =>
			entry
				.setTitle('New text')
				.setIcon(TEXT_ICON)
				.onClick(atLine(textAnchor, (line) => openNewText(view, placeOn(textPlace, line)))),
		);
	}
	menu.addItem((entry) =>
		entry
			.setTitle('New heading')
			.setIcon('heading')
			.onClick(atAnchor(headingAnchor, (line) => addHeading(view, line === null ? 'top' : { afterSection: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Paste')
			.setIcon(PASTE_ICON)
			.onClick(atAnchor(headingAnchor, (line) => void pasteAt(view, { endOf: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Share')
			.setIcon(SHARE_ICON)
			.onClick(() => void shareList(view)),
	);
	menu.addItem((entry) => entry.setTitle('Tag list…').setIcon('tag').onClick(() => openListTags(view)));
	menu.addItem((entry) =>
		entry
			.setTitle('Show archived items')
			.setIcon('archive')
			.setChecked(view.showArchived)
			.onClick(() => view.toggleArchived()),
	);
	addStarredOnlyItem(menu, view.starredOnly, () => toggleStarredOnly(view));
	addCollapseAllEntries(view, model, menu);
	menu.addSeparator();
	menu.addItem((entry) =>
		entry
			.setTitle('Open schedule')
			.setIcon(SCHEDULE_ICON)
			.onClick(() => void openSchedule(view.app.workspace)),
	);
	menu.addSeparator();
	menu.addItem((entry) =>
		entry
			.setTitle('Edit in Markdown')
			.setIcon('file-text')
			.onClick(atLine(lastLine, (line) => editItemInMarkdown(view, line))),
	);
}

// Select, first and in a group of its own, for a row that isn't selected: it starts selecting with the
// row, or adds it while selecting.
export function addSelectEntry(view: PrinceListView, anchor: TrackedLine, menu: Menu): void {
	if (anchor.line !== null && view.selection.has(anchor.line)) return;
	menu.addItem((entry) =>
		entry
			.setTitle('Select')
			.setIcon('square-dashed')
			.onClick(atLine(anchor, (line) => selectRow(view, line))),
	);
	menu.addSeparator();
}

function addCollapseAllEntries(view: PrinceListView, model: ListModel, menu: Menu): void {
	const { canCollapse, canExpand } = collapseChoices(headingLinesOf(model), view.collapsed.lines());
	if (!canCollapse && !canExpand) return;
	menu.addSeparator();
	if (canCollapse) {
		menu.addItem((entry) =>
			entry
				.setTitle('Collapse all headings')
				.setIcon('chevrons-down-up')
				.onClick(() => {
					// Read again: the list can change while the menu is open.
					view.collapsed.collapseAll(headingLinesOf(view.parse().model));
					view.render();
				}),
		);
	}
	if (canExpand) {
		menu.addItem((entry) =>
			entry
				.setTitle('Expand all headings')
				.setIcon('chevrons-up-down')
				.onClick(() => {
					// Also drops collapsed lines that are no longer headings, which nothing shows.
					view.collapsed.clear();
					view.render();
				}),
		);
	}
}

function headingLinesOf(model: ListModel): number[] {
	return model.sections.flatMap(({ headingLine }) => (headingLine === null ? [] : [headingLine]));
}

// Typing waits 2 seconds to be saved, so it is saved first for the Markdown to show it.
export function editItemInMarkdown(view: PrinceListView, line: number): void {
	const file = view.file;
	if (!file) return;
	enqueueAt(view, line, async (pending) => {
		try {
			await view.save();
		} catch (error) {
			console.error(error);
			new Notice(SAVE_FAILED_NOTICE);
			return;
		}
		if (pending?.line != null) await editInMarkdown(view.app.workspace, file, pending.line);
	});
}

// A place with no line to track, the part before the first heading, acts with null.
function atAnchor(anchor: TrackedLine | null, action: (line: number | null) => void): () => void {
	return anchor ? atLine(anchor, action) : () => action(null);
}
