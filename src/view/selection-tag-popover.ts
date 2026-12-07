import { Notice, setIcon } from 'obsidian';
import { tagChangeMessage, type TagChange } from '../core/group-menu';
import { sharedCarried } from '../core/inherited-tags';
import { rowTexts, sameRowTexts } from '../core/row-texts';
import { anyHeadingRefused, planGroupTag, selectionTags } from '../core/selection-tags';
import { tagChoices } from '../core/tag-choices';
import { contentStartLine } from '../obsidian/marker';
import { targetOf } from './dom';
import { queueGroupAction } from './group-write';
import { NAME_REFUSED_NOTICE } from './heading-field';
import type { PrinceListView } from './list-view';
import { showTagColor } from './row-marks';
import type { SelectionHost } from './selection-host';
import { buildTagField } from './tag-field';
import { TagModal } from './tag-modal';
import { stripTagOrder } from './tag-suggest';
import { openTagsPopover } from './tags-popover';

const SHEET_CLASS = 'princelists-tag-sheet';
const CHIPS_CLASS = 'princelists-tag-sheet-chips';
const CHOICES_CLASS = 'princelists-tag-sheet-choices';
const CHOICE_CLASS = 'princelists-tag-sheet-choice';
const REMOVE_CLASS = 'princelists-card-tag-remove';
const tagOf = new WeakMap<HTMLElement, string>();

const openModals = new WeakMap<SelectionHost, { modal: TagModal; draw: () => void }>();

/**
 * Opens the tag popover over the selection bar `bar` (or Obsidian's modal tag sheet when
 * `view.useModalPopovers` is set), for the selected items and headings. It shows their tags as
 * chips, each with a × that takes it off them all, and a field whose pick gives a tag to them all.
 */
export function openSelectionTagPopover(view: SelectionHost, bar: HTMLElement, more: HTMLElement): void {
	if (view.useModalPopovers) {
		openSelectionTagModal(view);
		return;
	}
	const lines = view.selection.lines();
	const { total, chips } = selectionTags(view.text, contentStartLine(view.text), lines, stripTagOrder(view));
	const opened = rowTexts(view.text, lines);
	openTagsPopover(view as PrinceListView, {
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

/** Refreshes an open selection tag modal, or closes it once nothing is selected. */
export function syncSelectionTagModal(view: SelectionHost): void {
	const open = openModals.get(view);
	if (!open) return;
	if (!view.selecting) open.modal.close();
	else open.draw();
}

function openSelectionTagModal(view: SelectionHost): void {
	openModals.get(view)?.modal.close();
	let chipsEl: HTMLElement | null = null;
	let choicesEl: HTMLElement | null = null;
	let inputEl: HTMLInputElement | null = null;

	const currentChoices = (typed: string) => {
		const { lines: parsed, model, inherited } = view.parse();
		const leaveOut = sharedCarried(parsed, model, inherited, view.selection.lines());
		return tagChoices(stripTagOrder(view), leaveOut, typed);
	};

	const draw = () => {
		if (!chipsEl || !choicesEl || !inputEl) return;
		const lines = view.selection.lines();
		const { total, chips } = selectionTags(view.text, contentStartLine(view.text), lines, stripTagOrder(view));
		chipsEl.empty();
		for (const { tag, count } of chips) {
			const label = count === total ? `#${tag}` : `#${tag} ${count} of ${total}`;
			const chip = chipsEl.createSpan({ cls: ['princelists-tag', 'princelists-card-tag'], text: label });
			const remove = chip.createEl('button', { cls: REMOVE_CLASS, attr: { 'aria-label': `Remove #${tag}` } });
			setIcon(remove, 'x');
			tagOf.set(remove, tag);
		}
		chipsEl.toggle(chips.length > 0);
		choicesEl.empty();
		for (const { tag, isNew } of currentChoices(inputEl.value)) {
			const choice = choicesEl.createEl('button', { cls: CHOICE_CLASS });
			setIcon(choice.createSpan({ cls: 'princelists-tag-suggestion-icon' }), 'tag');
			choice.createSpan({ text: isNew ? `New tag: #${tag}` : `#${tag}` });
			tagOf.set(choice, tag);
		}
	};

	const modal = new TagModal(
		view.app,
		(contentEl) => {
			const el = contentEl.createDiv({ cls: SHEET_CLASS });
			showTagColor(el, view.overdueLook.style.tagColor);
			chipsEl = el.createDiv({ cls: CHIPS_CLASS });
			const { input } = buildTagField(el);
			inputEl = input;
			choicesEl = el.createDiv({ cls: CHOICES_CLASS });
			input.addEventListener('input', draw);
			el.addEventListener('click', (evt) => {
				const target = targetOf(evt);
				if (!target) return;
				const remove = target.closest<HTMLElement>(`.${REMOVE_CLASS}`);
				const removed = remove ? tagOf.get(remove) : undefined;
				if (removed !== undefined) {
					changeTag(view, 'removeTag', removed);
					return;
				}
				const choice = target.closest<HTMLElement>(`.${CHOICE_CLASS}`);
				const chosen = choice ? tagOf.get(choice) : undefined;
				if (chosen !== undefined && inputEl) {
					changeTag(view, 'addTag', chosen);
					inputEl.value = '';
					draw();
				}
			});
			draw();
		},
		() => {
			if (openModals.get(view)?.modal === modal) openModals.delete(view);
			view.activeModals?.delete(modal);
			if (view.openModals !== undefined) view.openModals = Math.max(0, view.openModals - 1);
		},
	);
	openModals.set(view, { modal, draw });
	view.activeModals?.add(modal);
	if (view.openModals !== undefined) view.openModals++;
	modal.scope.register([], 'Enter', (evt) => {
		if (evt.isComposing || evt.target !== inputEl) return true;
		const typed = inputEl?.value ?? '';
		const first = typed.trim() === '' ? undefined : currentChoices(typed)[0];
		if (first && inputEl) {
			changeTag(view, 'addTag', first.tag);
			inputEl.value = '';
			draw();
		}
		return false;
	});
	modal.open();
}

function changeTag(view: SelectionHost, change: TagChange, tag: string): void {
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
