import type { Menu } from 'obsidian';
import { headingChoices } from '../core/group-edits';
import { contentStartLine } from '../obsidian/marker';
import type { SelectionHost } from './selection-host';
import { atLine, trackWhileShown } from './menu-anchor';

/**
 * Adds "Top of the list" and then the view's headings, in list order, to `menu`. Choosing one hands
 * its heading's line, or null for the top, to `onChoose`; the heading lines follow the view's edits
 * while the menu shows, and a heading that went shows a notice instead.
 */
export function addMoveChoices(view: SelectionHost, menu: Menu, onChoose: (headingLine: number | null) => void): void {
	for (const { label, headingLine } of headingChoices(view.text, contentStartLine(view.text))) {
		if (headingLine === null) {
			menu.addItem((item) => item.setTitle(label).onClick(() => onChoose(null)));
			continue;
		}
		const anchor = trackWhileShown(view, headingLine, menu);
		menu.addItem((item) => item.setTitle(label).onClick(atLine(anchor, onChoose)));
	}
}
