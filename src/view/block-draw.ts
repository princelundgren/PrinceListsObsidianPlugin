import { setIcon, type TFile } from 'obsidian';
import type { SectionRows } from '../core/display';
import type { OverdueStyle } from '../core/overdue';
import { dayOf } from '../core/when';
import { NEW_ITEM_CLASS } from './block-events';
import { dismissCard, refreshCard } from './card';
import { followCardPopover } from './card-float';
import { addCollapseArrow } from './collapse';
import { fitHeight, replaceKeeping } from './dom';
import type { ListBlock } from './list-block';
import { hideViewMenu } from './menu-press';
import { buildHeading, buildRow, buildText, ITEMS_CLASS } from './render-list';
import { clearSelection, drawSelection } from './select';
import { dropTextEditor, placeTextEditor } from './text-editor';

// Draws the block's title link, rows (keeping any open card mounted in place so focus and CodeMirror
// survive redraws), and the New item button.
export function drawBlockContent(
	block: ListBlock,
	rootEl: HTMLElement,
	file: TFile | null,
	message: string | null,
	shown: SectionRows[],
): void {
	if (!file || message !== null) {
		hideViewMenu(block);
		for (const modal of Array.from(block.activeModals)) modal.close();
		block.activeModals.clear();
		if (!block.compact) clearSelection(block);
		if (block.card) dismissCard(block);
		dropTextEditor(block);
		if (block.headingField) {
			block.editing.untrack(block.headingField.heading);
			block.headingField = null;
		}
		block.clearBlocks();
		rootEl.empty();
		rootEl.createDiv({ cls: 'princelists-block-message', text: message ?? '' });
		return;
	}
	const openCard = block.card;
	const active = rootEl.doc.activeElement;
	const keptCard = openCard && rootEl.contains(openCard.el) && active !== null && openCard.el.contains(active) ? openCard.el : null;
	const keptText =
		!keptCard && block.textEditor && rootEl.contains(block.textEditor.el) && active !== null && block.textEditor.el.contains(active)
			? block.textEditor.el
			: null;
	const keptHeading =
		!keptCard && !keptText && block.headingField && rootEl.contains(block.headingField.el) && active === block.headingField.el
			? block.headingField.el
			: null;
	const kept = keptCard ?? keptText ?? keptHeading;
	const cardLine = openCard ? (openCard.lostAt ?? block.selected) : null;
	const cardSlot = keptCard ? createEl('li') : null;
	const headingSlot = keptHeading ? createDiv() : null;
	const textPlace = placeTextEditor(block, keptText);
	const headingField = block.headingField;
	const headingFieldLine = headingField ? headingField.heading.line : null;

	const fresh = createDiv();
	const header = fresh.createDiv({ cls: 'princelists-block-header' });
	header.createEl('a', { cls: 'internal-link', text: file.basename, attr: { 'data-href': file.path, href: file.path } });
	const button = header.createEl('button', { cls: NEW_ITEM_CLASS, attr: { 'aria-label': 'New item' } });
	setIcon(button, 'plus');
	const nextRows = fresh.createDiv({ cls: 'princelists-block-rows' });
	let placedCard = openCard === null;
	let placedText = textPlace === null;
	let placedHeading = headingField === null;
	if (openCard && !keptCard) refreshCard(block, openCard);
	for (const section of shown) {
		if (section.heading) {
			if (!placedText && textPlace && section.heading.line >= textPlace.line) {
				placedText = true;
				nextRows.append(textPlace.el);
			}
			if (!placedCard && openCard && cardLine !== null && section.heading.line >= cardLine) {
				placedCard = true;
				nextRows.createEl('ul', { cls: ITEMS_CLASS }).append(cardSlot ?? openCard.el);
			}
			if (headingField && headingFieldLine === section.heading.line) {
				placedHeading = true;
				nextRows.append(headingSlot ?? headingField.el);
			} else {
				const headingEl = buildHeading(block, file.path, section.heading, block.blocks);
				if (!block.compact) addCollapseArrow(headingEl, section.collapsed);
				nextRows.append(headingEl);
			}
		}
		let list: HTMLUListElement | null = null;
		for (const row of section.rows) {
			const rowStart = row.kind === 'item' ? row.titleLine : row.start;
			if (!placedText && textPlace && rowStart >= textPlace.line) {
				placedText = true;
				list = null;
				nextRows.append(textPlace.el);
				if (row.kind === 'text' && row.start === textPlace.line) continue;
			}
			if (!placedCard && openCard && cardLine !== null && rowStart >= cardLine) {
				placedCard = true;
				list ??= nextRows.createEl('ul', { cls: ITEMS_CLASS });
				list.append(cardSlot ?? openCard.el);
				if (openCard.lostAt === null && row.kind === 'item' && row.titleLine === cardLine) continue;
			}
			if (row.kind === 'text') {
				if (block.compact) continue;
				list = null;
				nextRows.append(buildText(block, file.path, row, block.blocks));
				continue;
			}
			if (row.kind !== 'item') continue;
			list ??= nextRows.createEl('ul', { cls: ITEMS_CLASS });
			list.append(buildRow(block, file.path, row, block.blocks));
		}
	}
	if (!placedText && textPlace) nextRows.append(textPlace.el);
	if (!placedCard && openCard) nextRows.createEl('ul', { cls: ITEMS_CLASS }).append(cardSlot ?? openCard.el);
	if (headingField && !placedHeading) {
		block.editing.untrack(headingField.heading);
		block.headingField = null;
	}

	const slot = keptCard ? cardSlot : textPlace?.keeps ? textPlace.el : headingSlot;
	if (!rootEl.contains(block.rowsEl)) {
		rootEl.empty();
		rootEl.append(header, block.rowsEl);
		if (block.selectionBarEl) rootEl.append(block.selectionBarEl);
	} else {
		const existingHeader = rootEl.querySelector(':scope > .princelists-block-header');
		if (existingHeader) existingHeader.replaceWith(header);
		else rootEl.prepend(header);
		if (block.selectionBarEl && !rootEl.contains(block.selectionBarEl)) rootEl.append(block.selectionBarEl);
	}
	if (kept && slot && nextRows.contains(slot)) {
		replaceKeeping(block.rowsEl, nextRows, kept, slot);
	} else {
		block.rowsEl.replaceChildren(...Array.from(nextRows.childNodes));
	}

	for (const el of Array.from(block.blocks.keys())) {
		if (!rootEl.contains(el)) block.dropBlock(el);
	}
	if (openCard && keptCard === openCard.el) refreshCard(block, openCard);
	for (const field of rootEl.querySelectorAll('textarea')) fitHeight(field);
	followCardPopover(block);
	if (!block.compact) drawSelection(block);
}

export function rowsKey(file: TFile, overdue: OverdueStyle, sections: SectionRows[]): string {
	const drawn = sections.map(({ heading, collapsed, rows }) => [heading, collapsed, rows]);
	return JSON.stringify([file.path, dayOf(new Date()), overdue, drawn]);
}
