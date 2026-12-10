import { Menu, Notice } from 'obsidian';
import { NEW_ITEM_ICON } from '../constants';
import { addMenuPlaces } from '../core/add-menu';
import { collapseChoices } from '../core/collapsed';
import { planGroupDuplicate, planTextDuplicate } from '../core/duplicate';
import { inverse } from '../core/history';
import { planHeadingDelete, planItemDelete, type PlannedDelete } from '../core/list-actions';
import { itemAt, textBlockAt, type ListModel } from '../core/parse';
import { planTextDelete } from '../core/text-actions';
import { contentStartLine } from '../obsidian/marker';
import { editInMarkdown } from '../obsidian/switch';
import { addBlockCardItem, closeBlockCard, openBlockCard } from './block-card';
import { addBlockHeading, commitBlockHeadingField, openBlockHeadingField, openBlockHeadingTags } from './block-heading';
import { CARD_ACTIONS_CLASS, closeCard, isNewEmptyItem } from './card';
import { openTagField } from './card-tags';
import { revealCardTools } from './card-tools';
import { PASTE_ICON, pasteAt } from './clipboard-actions';
import { showUndoNotice } from './delete';
import { addItemClipAndMoveEntries, addTextClipEntries } from './item-clip-menu';
import { itemQuickMenu } from './item-quick-menu';
import type { ListBlock } from './list-block';
import { atLine, onMenuHide, trackWhileShown } from './menu-anchor';
import { showViewMenu } from './menu-press';
import { handleLinkMenu } from './notes';
import { openItemInListTab } from './open-item';
import { isInNestedBlock } from './own-rows';
import { showPictureMenu } from './picture-menu';
import { lineOf } from './render-list';
import { clearSelection, selectRow } from './select';
import { addGroupEntries } from './selection-menu';
import { SHARE_ICON, shareBlockList, shareBlockSection } from './share-actions';
import { closeTextEditor, openNewText, TEXT_ICON } from './text-editor';
import { showTextMenu } from './text-menu';
import { CHANGED_ELSEWHERE_NOTICE, enqueueAt, SAVE_FAILED_NOTICE, writeAction, writePlanned } from './write';

const MENU_TARGET_CLASS = 'princelists-menu-target';

export function handleBlockCardContextMenu(block: ListBlock, evt: MouseEvent, target: HTMLElement): boolean {
	if (isInNestedBlock(block.contentEl, target)) return false;
	if (showPictureMenu(block, evt, target)) {
		evt.stopPropagation();
		return true;
	}
	if (handleLinkMenu(block.app, block.sourcePath, evt, target, (menu, show) => showViewMenu(block, menu, show))) {
		evt.stopPropagation();
		return true;
	}
	if (showTextMenu(block, evt, target)) {
		evt.stopPropagation();
		return true;
	}
	if (block.card && block.card.el.contains(target)) {
		if (target.closest('input:not([type="checkbox"])')) {
			evt.stopPropagation();
			return true;
		}
		const line = block.selected;
		if (line === null) {
			evt.preventDefault();
			evt.stopPropagation();
			return true;
		}
		evt.preventDefault();
		evt.stopPropagation();
		const menu = new Menu();
		const anchor = trackWhileShown(block, line, menu);
		if (!isNewEmptyItem(block, line)) {
			const cardAnchor = block.card.el.querySelector<HTMLElement>(`.${CARD_ACTIONS_CLASS}`) ?? block.card.el;
			addItemClipAndMoveEntries(block, anchor, menu, cardAnchor, {
				isOpenCard: true,
				onDuplicate: (itemLine) => duplicateBlockItem(block, itemLine),
			});
		}
		addCardTailMenuItems(block, anchor, menu);
		showViewMenu(block, menu, () => menu.showAtMouseEvent(evt));
		return true;
	}
	return false;
}

export function showBlockRowMenu(block: ListBlock, evt: MouseEvent, rowEl: HTMLElement, titleLine: number): void {
	if (block.selection.has(titleLine)) {
		showBlockSelectionMenu(block, evt);
		return;
	}
	const { model } = block.parse();
	const item = itemAt(model, titleLine);
	if (!item) return;
	const menu = new Menu();
	const anchor = trackWhileShown(block, titleLine, menu);
	menu.addItem((entry) =>
		entry
			.setTitle('Select')
			.setIcon('list-checks')
			.onClick(atLine(anchor, (line) => selectRow(block, line))),
	);
	menu.addSeparator();
	itemQuickMenu(block, item, rowEl, anchor, menu, (line) => {
		openBlockCard(block, line);
		revealCardTools(block, () => openTagField(block));
	});
	menu.addItem((entry) =>
		entry
			.setTitle('New item below')
			.setIcon(NEW_ITEM_ICON)
			.onClick(atLine(anchor, (line) => addBlockCardItem(block, { after: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('New text below')
			.setIcon(TEXT_ICON)
			.onClick(atLine(anchor, (line) => openBlockNewText(block, { afterItem: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('New heading below')
			.setIcon('heading')
			.onClick(atLine(anchor, (line) => addBlockHeading(block, { afterItem: line }))),
	);
	menu.addSeparator();
	addItemClipAndMoveEntries(block, anchor, menu, rowEl, {
		onDuplicate: (line) => duplicateBlockItem(block, line),
	});
	addCardTailMenuItems(block, anchor, menu);
	rowEl.addClass(MENU_TARGET_CLASS);
	onMenuHide(menu, () => rowEl.removeClass(MENU_TARGET_CLASS));
	showViewMenu(block, menu, () => menu.showAtMouseEvent(evt));
}

export function showBlockHeadingMenu(block: ListBlock, evt: MouseEvent, headingEl: HTMLElement): void {
	const headingLine = lineOf(headingEl);
	if (headingLine === null) return;
	if (block.selection.has(headingLine)) {
		showBlockSelectionMenu(block, evt);
		return;
	}
	const { model } = block.parse();
	if (!model.sections.some((section) => section.headingLine === headingLine)) return;
	const menu = new Menu();
	const anchor = trackWhileShown(block, headingLine, menu);
	menu.addItem((entry) =>
		entry
			.setTitle('Select')
			.setIcon('list-checks')
			.onClick(atLine(anchor, (line) => selectRow(block, line))),
	);
	menu.addSeparator();
	menu.addItem((entry) =>
		entry
			.setTitle('New item')
			.setIcon(NEW_ITEM_ICON)
			.onClick(atLine(anchor, (line) => addBlockCardItem(block, { firstUnder: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('New text')
			.setIcon(TEXT_ICON)
			.onClick(atLine(anchor, (line) => openBlockNewText(block, { underHeading: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('New heading below')
			.setIcon('heading')
			.onClick(atLine(anchor, (line) => addBlockHeading(block, { afterSection: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Paste')
			.setIcon(PASTE_ICON)
			.onClick(atLine(anchor, (line) => void pasteAt(block, { firstUnder: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Share section')
			.setIcon(SHARE_ICON)
			.onClick(atLine(anchor, (line) => void shareBlockSection(block, line))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Rename heading')
			.setIcon('pencil')
			.onClick(atLine(anchor, (line) => openBlockHeadingField(block, line))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Tag…')
			.setIcon('tag')
			.onClick(atLine(anchor, (line) => openBlockHeadingTags(block, line))),
	);
	menu.addSeparator();
	menu.addItem((entry) =>
		entry
			.setTitle('Edit in Markdown')
			.setIcon('file-text')
			.onClick(atLine(anchor, (line) => editBlockItemInMarkdown(block, line))),
	);
	addBlockCollapseAllEntries(block, model, menu);
	menu.addSeparator();
	menu.addItem((entry) =>
		entry
			.setTitle('Delete heading')
			.setIcon('trash-2')
			.onClick(atLine(anchor, (line) => deleteBlockHeading(block, line))),
	);
	headingEl.addClass(MENU_TARGET_CLASS);
	onMenuHide(menu, () => headingEl.removeClass(MENU_TARGET_CLASS));
	showViewMenu(block, menu, () => menu.showAtMouseEvent(evt));
}

function addBlockCollapseAllEntries(block: ListBlock, model: ListModel, menu: Menu): void {
	const { canCollapse, canExpand } = collapseChoices(headingLinesOf(model), block.collapsed.lines());
	if (!canCollapse && !canExpand) return;
	menu.addSeparator();
	if (canCollapse) {
		menu.addItem((entry) =>
			entry
				.setTitle('Collapse all headings')
				.setIcon('chevrons-down-up')
				.onClick(() => {
					block.collapsed.collapseAll(headingLinesOf(block.parse().model));
					block.render();
				}),
		);
	}
	if (canExpand) {
		menu.addItem((entry) =>
			entry
				.setTitle('Expand all headings')
				.setIcon('chevrons-up-down')
				.onClick(() => {
					block.collapsed.clear();
					block.render();
				}),
		);
	}
}

function headingLinesOf(model: ListModel): number[] {
	return model.sections.flatMap(({ headingLine }) => (headingLine === null ? [] : [headingLine]));
}

function deleteBlockHeading(block: ListBlock, headingLine: number): void {
	const file = block.file;
	enqueueAt(block, headingLine, async (pending) => {
		if (block.viewClosed || block.file !== file) return;
		const deleted = await writePlanned(block, (text) =>
			pending?.line == null ? null : planHeadingDelete(text, contentStartLine(text), pending.line),
		);
		if (!deleted || block.viewClosed || block.file !== file) return;
		block.render();
		showUndoNotice('Heading deleted.', () => void block.enqueue(() => undoBlockWrite(block, file, deleted.undo)));
	});
}

export function showBlockTextMenu(block: ListBlock, evt: MouseEvent, textEl: HTMLElement): void {
	const line = lineOf(textEl);
	if (line === null || !textBlockAt(block.parse().model, line)) return;
	const menu = new Menu();
	const anchor = trackWhileShown(block, line, menu);
	menu.addItem((entry) =>
		entry
			.setTitle('New item below')
			.setIcon(NEW_ITEM_ICON)
			.onClick(atLine(anchor, (start) => addBlockCardItem(block, { afterText: start }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('New text below')
			.setIcon(TEXT_ICON)
			.onClick(atLine(anchor, (start) => openBlockNewText(block, { afterText: start }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('New heading below')
			.setIcon('heading')
			.onClick(atLine(anchor, (start) => addBlockHeading(block, { afterText: start }))),
	);
	menu.addSeparator();
	addTextClipEntries(block, anchor, menu, (start) => duplicateBlockText(block, start));
	menu.addItem((entry) =>
		entry
			.setTitle('Edit in Markdown')
			.setIcon('file-text')
			.onClick(atLine(anchor, (start) => editBlockItemInMarkdown(block, start))),
	);
	menu.addSeparator();
	menu.addItem((entry) =>
		entry
			.setTitle('Delete text')
			.setIcon('trash-2')
			.onClick(atLine(anchor, (start) => deleteBlockText(block, start))),
	);
	textEl.addClass(MENU_TARGET_CLASS);
	onMenuHide(menu, () => textEl.removeClass(MENU_TARGET_CLASS));
	showViewMenu(block, menu, () => menu.showAtMouseEvent(evt));
}

export function showBlockAddMenu(block: ListBlock, evt: MouseEvent): void {
	const currentPlaces = () => {
		const excludeLine = isNewEmptyItem(block) ? block.selected : null;
		const selected = excludeLine !== null ? null : block.selected;
		return addMenuPlaces(block.parse().model, selected, excludeLine);
	};
	const places = currentPlaces();
	const menu = new Menu();
	menu.addItem((entry) =>
		entry
			.setTitle('New item')
			.setIcon(NEW_ITEM_ICON)
			.onClick(() => addBlockCardItem(block, 'first')),
	);
	if (places.text) {
		menu.addItem((entry) =>
			entry
				.setTitle('New text')
				.setIcon(TEXT_ICON)
				.onClick(() => {
					const { text } = currentPlaces();
					if (text) openBlockNewText(block, text);
				}),
		);
	}
	menu.addItem((entry) =>
		entry
			.setTitle('New heading')
			.setIcon('heading')
			.onClick(() => addBlockHeading(block, currentPlaces().heading)),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Paste')
			.setIcon(PASTE_ICON)
			.onClick(() => void pasteAt(block, 'first')),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Share')
			.setIcon(SHARE_ICON)
			.onClick(() => void shareBlockList(block)),
	);
	showViewMenu(block, menu, () => menu.showAtMouseEvent(evt));
}

function showBlockSelectionMenu(block: ListBlock, evt: MouseEvent): void {
	const menu = new Menu();
	addGroupEntries(block, menu);
	showViewMenu(block, menu, () => menu.showAtMouseEvent(evt));
}

export function openBlockNewText(block: ListBlock, place: Parameters<typeof openNewText>[1]): void {
	clearSelection(block);
	commitBlockHeadingField(block);
	openNewText(block, place);
}

function duplicateBlockText(block: ListBlock, start: number): void {
	const file = block.file;
	enqueueAt(block, start, async (pending) => {
		if (block.viewClosed || block.file !== file) return;
		let before = '';
		const written = await writePlanned(block, (text) => {
			before = text;
			return pending?.line == null ? null : planTextDuplicate(text, contentStartLine(text), pending.line);
		});
		if (!written || block.viewClosed || block.file !== file) return;
		block.render();
		const undo = { next: before, expected: written.next, edit: inverse(written.edit, written.next, before) };
		showUndoNotice('Text duplicated.', () => void block.enqueue(() => undoBlockWrite(block, file, undo)));
	});
}

function deleteBlockText(block: ListBlock, start: number): void {
	const file = block.file;
	enqueueAt(block, start, async (pending) => {
		if (block.viewClosed || block.file !== file) return;
		const deleted = await writePlanned(block, (text) =>
			pending?.line == null ? null : planTextDelete(text, contentStartLine(text), pending.line),
		);
		if (!deleted || block.viewClosed || block.file !== file) return;
		block.render();
		showUndoNotice('Text deleted.', () => void block.enqueue(() => undoBlockWrite(block, file, deleted.undo)));
	});
}

export function showBlockCardActionsMenu(block: ListBlock, button: HTMLElement): void {
	const line = block.selected;
	if (line === null) return;
	const menu = new Menu();
	const anchor = trackWhileShown(block, line, menu);
	if (!isNewEmptyItem(block, line)) {
		addItemClipAndMoveEntries(block, anchor, menu, button, {
			isOpenCard: true,
			onDuplicate: (itemLine) => duplicateBlockItem(block, itemLine),
		});
	}
	addCardTailMenuItems(block, anchor, menu);
	const { left, bottom, width } = button.getBoundingClientRect();
	showViewMenu(block, menu, () => menu.showAtPosition({ x: left, y: bottom, width, overlap: true, left: true }, button.doc));
}

export function openBlockItemInList(block: ListBlock, line: number, closingEmpty = false): void {
	const file = block.file;
	if (!file) return;
	const closingEmptySelf = closingEmpty || isNewEmptyItem(block, line);
	const pending = block.editing.track(line);
	commitBlockHeadingField(block);
	if (block.card) closeCard(block);
	closeTextEditor(block, null);
	void block.enqueue(async () => {
		try {
			try {
				await block.save();
			} catch (error) {
				console.error(error);
				new Notice(SAVE_FAILED_NOTICE);
				return;
			}
			if (block.viewClosed) return;
			if (block.file !== file) {
				new Notice(CHANGED_ELSEWHERE_NOTICE);
				return;
			}
			const targetLine = pending.line;
			const lineText = targetLine === null ? undefined : block.lines()[targetLine]?.text;
			if (targetLine === null || lineText === undefined) {
				if (closingEmptySelf) await block.app.workspace.openLinkText(file.path, block.sourcePath, false);
				else new Notice(CHANGED_ELSEWHERE_NOTICE);
				return;
			}
			await openItemInListTab(block.app, file, targetLine, lineText);
		} finally {
			block.editing.untrack(pending);
		}
	});
}

function addCardTailMenuItems(block: ListBlock, anchor: ReturnType<typeof trackWhileShown>, menu: Menu): void {
	menu.addItem((entry) =>
		entry
			.setTitle('Open in list')
			.setIcon('arrow-up-right')
			.onClick(atLine(anchor, (line) => openBlockItemInList(block, line))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Edit in Markdown')
			.setIcon('file-text')
			.onClick(atLine(anchor, (line) => editBlockItemInMarkdown(block, line))),
	);
	menu.addSeparator();
	menu.addItem((entry) =>
		entry
			.setTitle('Delete item')
			.setIcon('trash-2')
			.onClick(atLine(anchor, (line) => deleteBlockCardItem(block, line))),
	);
}

function editBlockItemInMarkdown(block: ListBlock, line: number): void {
	const file = block.file;
	if (!file) return;
	commitBlockHeadingField(block);
	enqueueAt(block, line, async (pending) => {
		try {
			await block.save();
		} catch (error) {
			console.error(error);
			new Notice(SAVE_FAILED_NOTICE);
			return;
		}
		if (block.viewClosed) return;
		if (pending?.line == null || block.file !== file) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			return;
		}
		await editInMarkdown(block.app.workspace, file, pending.line);
	});
}

function duplicateBlockItem(block: ListBlock, titleLine: number): void {
	const file = block.file;
	enqueueAt(block, titleLine, async (pending) => {
		if (block.viewClosed || block.file !== file) return;
		let before = '';
		const written = await writePlanned(block, (text) => {
			before = text;
			return pending?.line == null ? null : planGroupDuplicate(text, contentStartLine(text), [pending.line]);
		});
		if (!written || block.viewClosed || block.file !== file) return;
		block.render();
		const undo = { next: before, expected: written.next, edit: inverse(written.edit, written.next, before) };
		showUndoNotice('1 item duplicated.', () => void block.enqueue(() => undoBlockWrite(block, file, undo)));
	});
}

function deleteBlockCardItem(block: ListBlock, titleLine: number): void {
	if (isNewEmptyItem(block, titleLine)) {
		closeBlockCard(block);
		return;
	}
	const file = block.file;
	enqueueAt(block, titleLine, async (pending) => {
		if (block.viewClosed || block.file !== file) return;
		const deleted = await writePlanned(block, (text) =>
			pending?.line == null ? null : planItemDelete(text, contentStartLine(text), pending.line),
		);
		if (!deleted || block.viewClosed || block.file !== file) return;
		block.render();
		showUndoNotice('Item deleted.', () => void block.enqueue(() => undoBlockWrite(block, file, deleted.undo)));
	});
}

export async function undoBlockWrite(block: ListBlock, file: ListBlock['file'], undo: PlannedDelete['undo']): Promise<void> {
	if (block.viewClosed || block.file !== file || block.text !== undo.expected) {
		new Notice("This list changed since that action, so it can't be undone.");
		return;
	}
	if ((await writeAction(block, undo.next, undo.expected, undefined, undo.edit)) === 'written') block.render();
}
