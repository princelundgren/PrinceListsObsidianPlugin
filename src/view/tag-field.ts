import { setIcon } from 'obsidian';
import { addHiddenLabel } from './dom';

/** The text box of every tag field: the card's and the tag popovers'. */
export const TAG_INPUT_CLASS = 'princelists-tag-input';
const TAG_FIELD_CLASS = 'princelists-tag-field';
const TAG_FIELD_ICON_CLASS = 'princelists-tag-field-icon';

/**
 * Adds a tag field to `parent`: a text box labeled "Add tag", with the placeholder "Tags" and the tag
 * icon lying over its start, so a press on the icon is a press in the text box. Returns the field and
 * its text box.
 */
export function buildTagField(parent: HTMLElement): { el: HTMLElement; input: HTMLInputElement } {
	const el = parent.createDiv({ cls: TAG_FIELD_CLASS });
	const input = el.createEl('input', { cls: TAG_INPUT_CLASS, type: 'text', attr: { placeholder: 'Tags' } });
	setIcon(el.createSpan({ cls: TAG_FIELD_ICON_CLASS }), 'tag');
	addHiddenLabel(input, 'Add tag');
	return { el, input };
}
