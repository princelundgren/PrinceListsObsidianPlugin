import { setIcon } from 'obsidian';
import { carriedTags, inheritedFor } from '../core/inherited-tags';
import { itemTags } from '../core/item-tags';
import { addTag, removeTag } from '../core/tag-edit';
import { CARD_TAG_LINE_CLASS } from './card-tag-line';
import { queueLineEdit } from './line-edit';
import type { PrinceListView } from './list-view';
import { buildTagField } from './tag-field';
import { TagSuggest, type TagTarget } from './tag-suggest';

const CARD_TAGS_CLASS = 'princelists-card-tags';
const CARD_TAG_CLASS = 'princelists-card-tag';
const TAG_BUTTON_CLASS = 'princelists-card-tag-button';
const TAG_REMOVE_CLASS = 'princelists-card-tag-remove';
const CARD_TAG_FIELD_CLASS = 'princelists-card-tag-field';

const tagOfRemove = new WeakMap<HTMLElement, string>();

/** Adds the "Add tag" button to `buttons`; call it first, so they read tag, star, repeat, day, ⋯. */
export function buildTagButton(buttons: HTMLElement): void {
	setIcon(buttons.createEl('button', { cls: TAG_BUTTON_CLASS, attr: { 'aria-label': 'Add tag' } }), 'tag');
}

/**
 * Adds the card's tag line to `tools`, before its buttons: its tags box, and the tag field while it's
 * open. Hidden while it has neither.
 */
export function buildCardTags(tools: HTMLElement): void {
	const line = tools.createDiv({ cls: CARD_TAG_LINE_CLASS });
	line.createDiv({ cls: CARD_TAGS_CLASS }).hide();
	line.hide();
}

/**
 * Shows `tags` as chips in the card's tags box, each with a "Remove tag" ×, in place of the chips it
 * had. Chips that already show `tags` stay, so a press on a × outlives the redraw or blur it starts.
 * The box hides with no chip.
 */
export function showCardTags(cardEl: HTMLElement, tags: readonly string[]): void {
	const box = cardEl.querySelector<HTMLElement>(`.${CARD_TAGS_CLASS}`);
	if (!box) return;
	if (!showsTags(box, tags)) {
		box.empty();
		for (const tag of tags) {
			const chip = box.createSpan({ cls: ['princelists-tag', CARD_TAG_CLASS], text: `#${tag}` });
			const remove = chip.createEl('button', { cls: TAG_REMOVE_CLASS, attr: { 'aria-label': 'Remove tag' } });
			setIcon(remove, 'x');
			tagOfRemove.set(remove, tag);
		}
	}
	box.toggle(tags.length > 0);
	showTagLine(box.parentElement);
}

// The tag line shows while it has a tag or the tag field.
function showTagLine(line: HTMLElement | null): void {
	const box = line?.querySelector<HTMLElement>(`.${CARD_TAGS_CLASS}`);
	line?.toggle(Boolean(line.querySelector(`.${CARD_TAG_FIELD_CLASS}`)) || (box?.childElementCount ?? 0) > 0);
}

// Exactly as written, not by sameTag: a tag whose case changed shows again.
function showsTags(box: HTMLElement, tags: readonly string[]): boolean {
	const shown = Array.from(box.querySelectorAll<HTMLElement>(`.${TAG_REMOVE_CLASS}`), (remove) => tagOfRemove.get(remove));
	return shown.length === tags.length && shown.every((tag, i) => tag === tags[i]);
}

/**
 * Opens the tag field after the card's tags, in place of the tag button, with its type-ahead, and
 * focuses it; leaves it as it is when it's open.
 */
export function openTagField(view: PrinceListView): void {
	if (view.tagField) return;
	const button = tagButtonOf(view);
	const line = view.card?.el.querySelector<HTMLElement>(`.${CARD_TAG_LINE_CLASS}`);
	if (!button || !line) return;
	const { el, input } = buildTagField(line);
	el.addClass(CARD_TAG_FIELD_CLASS);
	showTagLine(line);
	button.hide();
	view.tagField = { el, input, suggest: new TagSuggest(view, input, cardTagTarget(view)) };
	input.focus();
}

// The open card's item when asked, which may have moved since the field opened.
function cardTagTarget(view: PrinceListView): TagTarget {
	return {
		tagsToLeaveOut: () => {
			if (view.selected === null) return [];
			const { lines, model, inherited } = view.parse();
			return carriedTags(itemTags(lines[view.selected]?.text ?? '').tags, inheritedFor(model, inherited, view.selected));
		},
		choose: (tag) => {
			if (view.selected !== null) queueLineEdit(view, view.selected, (text) => addTag(text, tag));
			escapeTagField(view);
		},
	};
}

/** Closes the tag field and its suggestions, whose own popover sits outside the view's element, and shows the tag button again. */
export function closeTagField(view: PrinceListView): void {
	const open = view.tagField;
	if (!open) return;
	view.tagField = null;
	open.suggest.close();
	const line = open.el.parentElement;
	open.el.remove();
	showTagLine(line);
	tagButtonOf(view)?.show();
}

/** Closes the tag field and focuses the tag button, so the card keeps focus. */
export function escapeTagField(view: PrinceListView): void {
	closeTagField(view);
	tagButtonOf(view)?.focus();
}

/**
 * Opens the tag field for a click on the tag button, or takes a tag off the open card's item for one
 * on a chip's ×. Returns whether `target` was on either.
 */
export function cardTagsClick(view: PrinceListView, target: HTMLElement): boolean {
	if (target.closest(`.${TAG_BUTTON_CLASS}`)) {
		openTagField(view);
		return true;
	}
	const remove = target.closest<HTMLElement>(`.${TAG_REMOVE_CLASS}`);
	const tag = remove ? tagOfRemove.get(remove) : undefined;
	if (!remove || tag === undefined) return false;
	// The redraw after the write takes the ×, which would drop focus out of the card.
	if (remove.doc.activeElement === remove) tagButtonOf(view)?.focus();
	if (view.selected !== null) queueLineEdit(view, view.selected, (text) => removeTag(text, tag));
	return true;
}

function tagButtonOf(view: PrinceListView): HTMLElement | null {
	return view.card?.el.querySelector<HTMLElement>(`.${TAG_BUTTON_CLASS}`) ?? null;
}
