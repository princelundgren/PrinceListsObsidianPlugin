import { Notice } from 'obsidian';
import { tagChangeMessage, type TagChange } from '../core/group-menu';
import { sharedCarried } from '../core/inherited-tags';
import { rowTexts, sameRowTexts } from '../core/row-texts';
import { anyHeadingRefused, planGroupTag, selectionTags } from '../core/selection-tags';
import { contentStartLine } from '../obsidian/marker';
import { queueGroupAction } from './group-write';
import { NAME_REFUSED_NOTICE } from './heading-field';
import type { PrinceListView } from './list-view';
import { stripTagOrder } from './tag-suggest';
import { openTagsPopover } from './tags-popover';

/**
 * Opens the tag popover over the selection bar `bar`, as wide as it, for the selected items and
 * headings (a menu's target). It shows their tags as chips, each with a × that takes it off them all,
 * and a field whose pick gives a tag to them all. It closes once the view stops selecting, or the selected
 * rows or their text differ from those it opened with. Escape sends focus back to `more`, the bar's
 * More button, and a pick to the list.
 */
export function openSelectionTagPopover(view: PrinceListView, bar: HTMLElement, more: HTMLElement): void {
	const lines = view.selection.lines();
	const { total, chips } = selectionTags(view.text, contentStartLine(view.text), lines, stripTagOrder(view));
	const opened = rowTexts(view.text, lines);
	openTagsPopover(view, {
		label: 'Tag the selection',
		anchor: () => bar,
		side: 'above',
		width: 'anchor',
		button: null,
		returnFocusTo: () => more,
		chips: chips.map(({ tag, count }) => ({ tag, text: count === total ? `#${tag}` : `#${tag} ${count} of ${total}` })),
		// The selection when asked, which is the one it opened with: any change closes the popover.
		tagsToLeaveOut: () => {
			const { lines: parsed, model, inherited } = view.parse();
			return sharedCarried(parsed, model, inherited, view.selection.lines());
		},
		add: (tag) => changeTag(view, 'addTag', tag),
		remove: (tag) => changeTag(view, 'removeTag', tag),
		isStale: () => !view.selecting || !sameRowTexts(rowTexts(view.text, view.selection.lines()), opened),
	});
}

function changeTag(view: PrinceListView, change: TagChange, tag: string): void {
	queueGroupAction(
		view,
		view.selection.lines(),
		(text, contentStart, rows) => {
			const planned = planGroupTag(text, contentStart, rows, change, tag);
			if (!planned && anyHeadingRefused(text, contentStart, rows, change, tag)) new Notice(NAME_REFUSED_NOTICE);
			return planned;
		},
		(written) => tagChangeMessage(change, tag, written.items, written.headings),
	);
}
