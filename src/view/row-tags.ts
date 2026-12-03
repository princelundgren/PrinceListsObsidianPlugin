import { carriedTags, inheritedFor } from '../core/inherited-tags';
import { itemTags } from '../core/item-tags';
import { addTag, removeTag } from '../core/tag-edit';
import { queueLineEdit } from './line-edit';
import type { PrinceListView } from './list-view';
import { ownElement } from './own-rows';
import { ITEM_CLASS, LINE_ATTR } from './render-list';
import { openTagsPopover } from './tags-popover';

/**
 * Opens the tag popover below the item row on `line` while it fits, else on the roomier side,
 * left-aligned with the row, which it highlights while open: the tags at the end of its title as
 * chips, each with a × that takes it off, and a field whose pick adds a tag there. It closes once
 * the Markdown differs from what it opened with, or the row isn't drawn. Nothing opens when the row
 * isn't drawn.
 */
export function openRowTags(view: PrinceListView, line: number): void {
	const opened = view.text;
	const tags = itemTags(view.lines()[line]?.text ?? '');
	openTagsPopover(view, {
		label: 'Tag the item',
		anchor: () => ownElement(view.contentEl, `.${ITEM_CLASS}[${LINE_ATTR}="${line}"]`),
		side: 'below',
		align: 'start',
		highlight: true,
		button: null,
		chips: tags.tailTags.map((tag) => ({ tag, text: `#${tag}` })),
		tagsToLeaveOut: () => {
			const { model, inherited } = view.parse();
			return carriedTags(tags.tags, inheritedFor(model, inherited, line));
		},
		add: (tag) => queueLineEdit(view, line, (text) => addTag(text, tag)),
		remove: (tag) => queueLineEdit(view, line, (text) => removeTag(text, tag)),
		isStale: () => view.text !== opened,
	});
}
