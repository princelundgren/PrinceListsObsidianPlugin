import { setIcon, type Modal } from 'obsidian';
import { itemTags } from '../core/item-tags';
import { addTag, removeTag } from '../core/tag-edit';
import { cardTagChoices } from './card-tag-choices';
import { targetOf } from './dom';
import { queueLineEdit } from './line-edit';
import type { PrinceListView } from './list-view';
import { showTagColor } from './row-marks';
import { buildTagField } from './tag-field';
import { TagModal } from './tag-modal';

const SHEET_CLASS = 'princelists-tag-sheet';
const CHIPS_CLASS = 'princelists-tag-sheet-chips';
const CHOICES_CLASS = 'princelists-tag-sheet-choices';
const CHOICE_CLASS = 'princelists-tag-sheet-choice';
const REMOVE_CLASS = 'princelists-card-tag-remove';

/** The open sheet: its modal, the item's tags, the tags to tap, and the text box that filters them. */
export interface TagSheet {
	modal: Modal;
	chipsEl: HTMLElement;
	choicesEl: HTMLElement;
	input: HTMLInputElement;
}

const tagOf = new WeakMap<HTMLElement, string>();

/**
 * Opens the card's tag sheet over the view: the item's tags with their ×, a Tags field and the list's
 * other tags to tap. It stays open after each add or remove, and `restoreFocus` runs when the user
 * closes it with focus nowhere, not when `closeTagSheet` does. Its content is outside the view, so
 * it takes its own click, input and Enter handling. No field takes focus as it opens, which would
 * raise the keyboard over the tags at once.
 */
export function openTagSheet(view: PrinceListView, restoreFocus: () => void): void {
	if (view.tagSheet || view.selected === null) return;
	const modal = new TagModal(
		view.app,
		(contentEl) => {
			const el = contentEl.createDiv({ cls: SHEET_CLASS });
			if (view.overdueLook) showTagColor(el, view.overdueLook.style.tagColor);
			const chipsEl = el.createDiv({ cls: CHIPS_CLASS });
			const { input } = buildTagField(el);
			const choicesEl = el.createDiv({ cls: CHOICES_CLASS });
			view.tagSheet = { modal, chipsEl, choicesEl, input };
			input.addEventListener('input', () => drawTagSheet(view));
			el.addEventListener('click', (evt) => {
				const target = targetOf(evt);
				if (target) sheetClick(view, target);
			});
			drawTagSheet(view);
		},
		() => {
			if (view.tagSheet?.modal !== modal) return;
			view.tagSheet = null;
			const { body, activeElement } = view.contentEl.doc;
			if (activeElement === body || activeElement === null) restoreFocus();
		},
	);
	modal.scope.register([], 'Enter', (evt) => {
		// An input method's Enter confirms what it's composing, not the tag.
		if (evt.isComposing || evt.target !== view.tagSheet?.input) return true;
		addTyped(view);
		return false;
	});
	modal.open();
}

/** Closes the tag sheet, if it's open. */
export function closeTagSheet(view: PrinceListView): void {
	const open = view.tagSheet;
	if (!open) return;
	// Cleared first, so the modal's own close, which runs onClose, finds nothing left to do.
	view.tagSheet = null;
	open.modal.close();
}

/** Draws the sheet again from the item's line and the text in its field; call it after the line changes. */
export function drawTagSheet(view: PrinceListView): void {
	const open = view.tagSheet;
	if (!open || view.selected === null) return;
	const { tailTags } = itemTags(view.lines()[view.selected]?.text ?? '');
	open.chipsEl.empty();
	for (const tag of tailTags) {
		const chip = open.chipsEl.createSpan({ cls: ['princelists-tag', 'princelists-card-tag'], text: `#${tag}` });
		const remove = chip.createEl('button', { cls: REMOVE_CLASS, attr: { 'aria-label': 'Remove tag' } });
		setIcon(remove, 'x');
		tagOf.set(remove, tag);
	}
	open.chipsEl.toggle(tailTags.length > 0);
	open.choicesEl.empty();
	for (const { tag, isNew } of cardTagChoices(view, open.input.value)) {
		const choice = open.choicesEl.createEl('button', { cls: CHOICE_CLASS });
		setIcon(choice.createSpan({ cls: 'princelists-tag-suggestion-icon' }), 'tag');
		choice.createSpan({ text: isNew ? `New tag: #${tag}` : `#${tag}` });
		tagOf.set(choice, tag);
	}
}

function sheetClick(view: PrinceListView, target: HTMLElement): void {
	const remove = target.closest<HTMLElement>(`.${REMOVE_CLASS}`);
	const removed = remove ? tagOf.get(remove) : undefined;
	if (removed !== undefined) {
		if (view.selected !== null) queueLineEdit(view, view.selected, (text) => removeTag(text, removed));
		return;
	}
	const choice = target.closest<HTMLElement>(`.${CHOICE_CLASS}`);
	const tag = choice ? tagOf.get(choice) : undefined;
	if (tag !== undefined) addChosen(view, tag);
}

// The first match for the typed text, or the typed tag as new; nothing for empty or non-tag text.
function addTyped(view: PrinceListView): void {
	const typed = view.tagSheet?.input.value ?? '';
	const first = typed.trim() === '' ? undefined : cardTagChoices(view, typed)[0];
	if (first) addChosen(view, first.tag);
}

// Draws the choices for the emptied field now; the write, once it lands, redraws the sheet from the
// line, moving the tag from the choices to the item's tags.
function addChosen(view: PrinceListView, tag: string): void {
	if (view.selected === null || !view.tagSheet) return;
	queueLineEdit(view, view.selected, (text) => addTag(text, tag));
	view.tagSheet.input.value = '';
	drawTagSheet(view);
}
