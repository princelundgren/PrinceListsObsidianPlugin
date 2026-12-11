import { Keymap, Platform } from 'obsidian';
import { sectionHeadingOf } from '../core/collapsed';
import { itemPlaceLine, planItemInsert, type ItemPlace } from '../core/list-actions';
import { contentStartLine } from '../obsidian/marker';
import { followPlace } from './add-button';
import { blockHeadingBlur, blockHeadingKeyDown, commitBlockHeadingField } from './block-heading';
import { showBlockCardActionsMenu } from './block-menu';
import {
	CARD_ACTIONS_CLASS,
	CARD_CLASS,
	CARD_STAR_CLASS,
	CARD_TITLE_CLASS,
	cardTitleBlur,
	cardTitleInput,
	closeCard,
	dismissCard,
	focusCardNotesEnd,
	isNewEmptyItem,
	openCard,
} from './card';
import { registerCardPopoverCleanup, refloatCardPopover } from './card-float';
import {
	closeRepeatPopover,
	escapeRepeatPopover,
	isInRepeatPopover,
	repeatClick,
	repeatInput,
	saveRepeat,
} from './card-repeat';
import { toggleCardStar } from './card-star';
import { registerCardTagLine } from './card-tag-line';
import { closeTagSheet } from './card-tag-sheet';
import { cardTagsClick, closeTagField, escapeTagField } from './card-tags';
import { CARD_TOOLS_CLASS } from './card-tools';
import {
	closeDateSelector,
	dateSelectorChange,
	dateSelectorClick,
	dateSelectorFocusOut,
	escapeDateSelector,
	isDateSelectorTime,
	isInDateSelector,
	writeDateSelectorTime,
} from './date-selector';
import { targetOf } from './dom';
import { notesText } from './editable-text';
import { keepOneLine } from './fields';
import { afterFieldInput, beforeFieldInput, endFieldHistory, startFieldHistory, stepField } from './field-undo';
import { barActionAt, FORMAT_BAR_CLASS } from './format';
import { enableMouseHold } from './hold-mouse';
import type { ListBlock } from './list-block';
import { hasOpenViewMenu, registerMenuPress } from './menu-press';
import { monthGridKeyDown } from './month-grid';
import { insertNoteLink } from './note-link-modal';
import { NOTES_CHECKBOX_SELECTOR, NOTES_DRAWN_CHECKBOX_SELECTOR } from './notes';
import { registerFileRedraws } from './notes-drawing';
import { applyNotesFormat } from './notes-keys';
import { activeTableCellText, hasNotesFocus } from './notes-table';
import { eventInNestedBlock, isInNestedBlock } from './own-rows';
import { registerPictureEvents } from './pictures';
import { registerPopoverPress } from './popover-press';
import { ITEM_CLASS, lineOf, TICK_SELECTOR } from './render-list';
import { clearSelection, extendSelection, keepTextUnselected } from './select';
import { closeTextEditor } from './text-editor';
import { queueTick } from './tick';
import { onElementWindow } from './window-return';
import { writePlanned } from './write';

// At most one top-level embedded list holds an open card per document, so popovers and focus never fight.
const openCardByDoc = new WeakMap<Document, ListBlock>();
const openCardDoc = new WeakMap<ListBlock, Document>();

/** Registers card, popover, menu, picture and outside-click listeners for a top-level embedded list. */
export function registerBlockCardEvents(block: ListBlock, rootEl: HTMLElement): void {
	// Clear any stale swallow flag on containerEl before menu/popover press handlers can set it for this press.
	block.registerDomEvent(
		block.containerEl,
		'pointerdown',
		() => {
			block.swallowNextClick = false;
		},
		{ capture: true },
	);
	registerMenuPress(block);
	registerPopoverPress(block);
	block.registerDomEvent(
		rootEl,
		'click',
		(evt) => {
			if (!block.swallowNextClick) return;
			block.swallowNextClick = false;
			evt.preventDefault();
			evt.stopPropagation();
		},
		{ capture: true },
	);
	registerCardPopoverCleanup(block);
	registerCardTagLine(block);
	registerFileRedraws(block);
	registerPictureEvents(block);
	enableMouseHold(block);

	block.registerDomEvent(rootEl, 'mousedown', (evt) => onMouseDown(block, evt));
	block.registerDomEvent(rootEl, 'pointerdown', (evt) => onPointerDown(block, evt));
	block.registerDomEvent(rootEl, 'beforeinput', (evt) => onBeforeInput(block, evt));
	block.registerDomEvent(rootEl, 'input', (evt) => onInput(block, evt));
	block.registerDomEvent(rootEl, 'change', (evt) => onChange(block, evt));
	block.registerDomEvent(rootEl, 'focusin', (evt) => onFocusIn(block, evt));
	block.registerDomEvent(rootEl, 'focusout', (evt) => onFocusOut(block, evt));
	block.registerDomEvent(rootEl, 'keydown', (evt) => onKeyDown(block, evt));
	onElementWindow(block, rootEl, (win) => {
		block.registerDomEvent(
			win.document,
			'pointerdown',
			(evt) => {
				if (rootEl.win === win) onDocPointerDown(block, evt);
			},
			{ capture: true },
		);
		block.registerDomEvent(win, 'resize', () => {
			if (rootEl.win === win) refloatCardPopover(block);
		});
	});
	block.register(
		rootEl.onWindowMigrated(() => {
			if (block.card) syncOpenBlockCard(block);
		}),
	);
}

/** Keeps one open card per document across every path that opens, closes or dismisses a card. */
export function syncOpenBlockCard(block: ListBlock): void {
	const prevDoc = openCardDoc.get(block);
	const doc = block.contentEl.doc;
	if (prevDoc && prevDoc !== doc && openCardByDoc.get(prevDoc) === block) {
		openCardByDoc.delete(prevDoc);
	}
	if (block.card) {
		const other = openCardByDoc.get(doc);
		if (other && other !== block) closeBlockCard(other);
		openCardByDoc.set(doc, block);
		openCardDoc.set(block, doc);
	} else {
		if (openCardByDoc.get(doc) === block) openCardByDoc.delete(doc);
		openCardDoc.delete(block);
	}
}

export function openBlockCard(block: ListBlock, titleLine: number, focusTitle = false, inserted?: Parameters<typeof openCard>[3]): void {
	commitBlockHeadingField(block);
	closeTextEditor(block, null);
	openCard(block, titleLine, focusTitle, inserted);
}

export function closeBlockCard(block: ListBlock, options?: { animate?: boolean }): void {
	if (!block.card) return;
	closeCard(block, options);
}

export function clearOpenBlockCard(block: ListBlock): void {
	const prevDoc = openCardDoc.get(block);
	if (prevDoc && openCardByDoc.get(prevDoc) === block) openCardByDoc.delete(prevDoc);
	openCardDoc.delete(block);
	const doc = block.contentEl.doc;
	if (openCardByDoc.get(doc) === block) openCardByDoc.delete(doc);
}

export function addBlockCardItem(block: ListBlock, place: ItemPlace): void {
	const file = block.file;
	const anchor = itemPlaceLine(place);
	const pending = anchor === null ? null : block.editing.track(anchor);
	clearSelection(block);
	commitBlockHeadingField(block);
	closeTextEditor(block, null);
	closeBlockCard(block);
	void block.enqueue(async () => {
		try {
			if (block.viewClosed || block.file !== file) return;
			const written = await writePlanned(block, (text) => {
				const followed = followPlace(place, pending?.line ?? null);
				return followed ? planItemInsert(text, contentStartLine(text), followed) : null;
			});
			if (!written || block.viewClosed || block.file !== file) return;
			const heading = sectionHeadingOf(block.parse().model, written.line);
			if (heading !== null) block.collapsed.expand(heading);
			block.render();
			openBlockCard(block, written.line, true, written.inserted);
		} finally {
			if (pending) block.editing.untrack(pending);
		}
	});
}

export function handleBlockCardClick(block: ListBlock, evt: MouseEvent, target: HTMLElement): boolean {
	if (isInNestedBlock(block.contentEl, target)) return false;
	if (block.textEditor?.el.contains(target)) {
		evt.stopPropagation();
		const action = barActionAt(target);
		if (action) {
			if (action === 'noteLink') insertNoteLink(block, activeTableCellText(block.textEditor.editor) ?? notesText(block, block.textEditor.editor));
			else applyNotesFormat(block.textEditor.editor, action);
			return true;
		}
		const notesBox = target.closest<HTMLInputElement>(NOTES_CHECKBOX_SELECTOR);
		if (notesBox && !notesBox.matches(NOTES_DRAWN_CHECKBOX_SELECTOR)) evt.preventDefault();
		return true;
	}
	const card = block.card;
	if (!card || !card.el.contains(target)) return false;
	// Keep clicks inside an open card from letting Live Preview switch the code block to raw Markdown.
	evt.stopPropagation();
	if (target.hasClass(FORMAT_BAR_CLASS) && !hasNotesFocus(card.editor)) {
		focusCardNotesEnd(block);
		return true;
	}
	const action = barActionAt(target);
	if (action) {
		if (card.editor) {
			if (action === 'noteLink') insertNoteLink(block, activeTableCellText(card.editor) ?? notesText(block, card.editor));
			else applyNotesFormat(card.editor, action);
		}
		return true;
	}
	const notesBox = target.closest<HTMLInputElement>(NOTES_CHECKBOX_SELECTOR);
	if (notesBox?.matches(NOTES_DRAWN_CHECKBOX_SELECTOR)) return true;
	if (notesBox) {
		evt.preventDefault();
		return true;
	}
	if (target.closest(TICK_SELECTOR)) {
		evt.preventDefault();
		queueTick(block, card.el);
		return true;
	}
	if (cardTagsClick(block, target)) return true;
	if (target.closest(`.${CARD_STAR_CLASS}`)) {
		toggleCardStar(block);
		return true;
	}
	if (repeatClick(block, target)) return true;
	if (dateSelectorClick(block, target)) return true;
	const actions = target.closest<HTMLElement>(`.${CARD_ACTIONS_CLASS}`);
	if (actions) {
		showBlockCardActionsMenu(block, actions);
		return true;
	}
	return true;
}

export function blockRowElement(block: ListBlock, target: Element): { rowEl: HTMLElement; line: number } | null {
	if (isInNestedBlock(block.contentEl, target)) return null;
	const rowEl = target.closest<HTMLElement>(`.${ITEM_CLASS}`);
	if (!rowEl || rowEl.hasClass(CARD_CLASS) || !block.rowsMatchText()) return null;
	const line = lineOf(rowEl);
	return line === null ? null : { rowEl, line };
}

export function closeBlockCardPopovers(block: ListBlock): void {
	closeTagField(block);
	closeTagSheet(block);
	closeRepeatPopover(block);
	closeDateSelector(block);
}

function onMouseDown(block: ListBlock, evt: MouseEvent): void {
	if (eventInNestedBlock(block.contentEl, evt)) return;
	keepTextUnselected(block, evt);
	const target = targetOf(evt);
	if (!target) return;
	if (target.closest(`.${FORMAT_BAR_CLASS}`)) evt.preventDefault();
	else if (!Platform.isMobile && hasNotesFocus(block.card?.editor) && target.closest(`.${CARD_TOOLS_CLASS}`)) evt.preventDefault();
}

function onPointerDown(block: ListBlock, evt: PointerEvent): void {
	if (eventInNestedBlock(block.contentEl, evt)) return;
	if (targetOf(evt)?.closest(`.${FORMAT_BAR_CLASS}`)) evt.preventDefault();
}

function onDocPointerDown(block: ListBlock, evt: PointerEvent): void {
	if (!evt.isPrimary || evt.button !== 0 || block.openModals > 0 || hasOpenViewMenu(block.contentEl.doc)) return;
	const target = evt.targetNode;
	if (block.headingField && (!target || !block.contentEl.contains(target))) {
		commitBlockHeadingField(block);
	}
	if (block.textEditor && (!target || !block.contentEl.contains(target))) {
		if (!block.shownMenu) closeTextEditor(block, null);
	}
	if (!block.card) return;
	if (block.shownMenu || block.tagField || block.tagSheet) return;
	if (target && block.card.el.contains(target)) return;
	if (target && block.contentEl.contains(target)) return;
	// Clicking outside the block closes a desktop popover first, keeping the card open.
	if (block.repeatPopover) {
		if (!block.repeatPopover.modal) closeRepeatPopover(block);
		return;
	}
	if (block.datePopover) {
		if (!block.datePopover.modal) closeDateSelector(block);
		return;
	}
	closeBlockCard(block);
}

function onBeforeInput(block: ListBlock, evt: InputEvent): void {
	if (!block.card || eventInNestedBlock(block.contentEl, evt)) return;
	const focused = block.contentEl.doc.activeElement;
	const field = focused?.instanceOf(HTMLTextAreaElement) && block.card.el.contains(focused) ? focused : null;
	const isHistory = evt.inputType === 'historyUndo' || evt.inputType === 'historyRedo';
	if (!isHistory) {
		if (field && evt.target === field) beforeFieldInput(field, evt.inputType);
	} else if (field && stepField(field, evt.inputType === 'historyUndo' ? 'undo' : 'redo')) {
		evt.preventDefault();
	} else if (evt.target !== focused) {
		evt.preventDefault();
	}
}

function onInput(block: ListBlock, evt: Event): void {
	if (eventInNestedBlock(block.contentEl, evt)) return;
	if (block.headingField && evt.target === block.headingField.el) {
		keepOneLine(block.headingField.el);
		return;
	}
	if (!block.card) return;
	repeatInput(block, evt);
	const target = Array.from(block.card.el.querySelectorAll('textarea')).find((field) => field === evt.target);
	if (!target) return;
	if (target.hasClass(CARD_TITLE_CLASS)) cardTitleInput(block, target);
	afterFieldInput(target);
}

function onChange(block: ListBlock, evt: Event): void {
	if (!block.card || eventInNestedBlock(block.contentEl, evt)) return;
	repeatInput(block, evt);
	dateSelectorChange(block, evt);
}

function onFocusIn(block: ListBlock, evt: FocusEvent): void {
	if (eventInNestedBlock(block.contentEl, evt)) return;
	const target = evt.targetNode;
	if (!target?.instanceOf(HTMLTextAreaElement) || !block.card?.el.contains(target)) return;
	startFieldHistory(target);
	if (target.hasClass(CARD_TITLE_CLASS)) block.editing.focusTitle();
}

function onFocusOut(block: ListBlock, evt: FocusEvent): void {
	if (eventInNestedBlock(block.contentEl, evt)) return;
	const target = evt.targetNode;
	if (!target?.instanceOf(HTMLElement)) return;
	blockHeadingBlur(block, target);
	if (!block.card) return;
	const related = evt.relatedTarget as Node | null;
	const focusing = related?.instanceOf(HTMLElement) ? related : null;
	if (target.instanceOf(HTMLTextAreaElement) && block.card.el.contains(target)) {
		endFieldHistory(target);
		if (target.hasClass(CARD_TITLE_CLASS)) cardTitleBlur(block, target);
	}
	if (block.tagField?.input === target && !block.tagField.el.contains(focusing)) closeTagField(block);
	dateSelectorFocusOut(block, target, focusing);
	if (block.card && block.card.lostAt !== null && !block.card.el.contains(focusing)) dismissCard(block);
}

function onKeyDown(block: ListBlock, evt: KeyboardEvent): void {
	if (eventInNestedBlock(block.contentEl, evt)) {
		evt.stopPropagation();
		return;
	}
	if (block.openModals > 0) return;
	if (blockHeadingKeyDown(block, evt)) return;
	const target = evt.targetNode;
	if (block.textEditor && target?.instanceOf(HTMLElement) && block.textEditor.el.contains(target)) {
		evt.stopPropagation();
		if (evt.key === 'Escape' && !evt.isComposing && !evt.defaultPrevented) {
			evt.preventDefault();
			closeTextEditor(block, null);
		}
		return;
	}
	if (
		!evt.isComposing &&
		target?.instanceOf(HTMLElement) &&
		!target.closest('input:not([type="checkbox"]), textarea, select, [contenteditable]') &&
		!isInDateSelector(block, target) &&
		!isInRepeatPopover(block, target) &&
		!block.shownMenu &&
		!hasOpenViewMenu(block.contentEl.doc) &&
		block.openModals === 0 &&
		(evt.key === 'ArrowUp' || evt.key === 'ArrowDown') &&
		evt.shiftKey &&
		!evt.altKey &&
		!Keymap.isModifier(evt, 'Mod') &&
		extendSelection(block, evt.key === 'ArrowUp' ? -1 : 1)
	) {
		evt.preventDefault();
		evt.stopPropagation();
		return;
	}
	if (!block.card) {
		if (
			!evt.isComposing &&
			target?.instanceOf(HTMLElement) &&
			!target.closest('input:not([type="checkbox"]), textarea, select, [contenteditable]') &&
			evt.key === 'Escape' &&
			block.selecting &&
			!block.shownMenu &&
			!hasOpenViewMenu(block.contentEl.doc) &&
			block.openModals === 0
		) {
			evt.preventDefault();
			evt.stopPropagation();
			clearSelection(block);
		}
		return;
	}
	if (!target?.instanceOf(HTMLElement) || !block.card.el.contains(target)) return;
	// Prevent Live Preview from intercepting keys (including IME composition) while interacting with an open card,
	// except ArrowUp/ArrowDown/Enter in the desktop tag field where AbstractInputSuggest's keymap scope handles them.
	const inTagField = target === block.tagField?.input;
	if (!inTagField || (evt.key !== 'ArrowDown' && evt.key !== 'ArrowUp' && evt.key !== 'Enter')) {
		evt.stopPropagation();
	}
	if (evt.isComposing) return;
	const grid = block.datePopover?.controls.grid;
	if (grid?.el.contains(target) && monthGridKeyDown(grid, evt)) return;
	if (evt.key === 'Escape' && !evt.defaultPrevented) {
		if (target === block.tagField?.input) {
			evt.preventDefault();
			escapeTagField(block);
		} else if (isInRepeatPopover(block, target)) {
			evt.preventDefault();
			escapeRepeatPopover(block);
		} else if (isInDateSelector(block, target)) {
			evt.preventDefault();
			escapeDateSelector(block);
		} else {
			evt.preventDefault();
			closeBlockCard(block);
		}
	} else if (evt.key === 'Enter' && !Keymap.isModifier(evt, 'Mod')) {
		if (target.instanceOf(HTMLInputElement) && isInRepeatPopover(block, target)) {
			evt.preventDefault();
			saveRepeat(block);
		} else if (isDateSelectorTime(block, target)) {
			evt.preventDefault();
			writeDateSelectorTime(block);
		} else if (target.hasClass(CARD_TITLE_CLASS)) {
			evt.preventDefault();
			if (evt.shiftKey) {
				const line = block.selected;
				if (line !== null && !isNewEmptyItem(block, line)) addBlockCardItem(block, { after: line });
			} else {
				closeBlockCard(block);
			}
		}
	}
}
