import { Notice } from 'obsidian';
import { groupState } from '../core/group-edits';
import { keyboardStepDrop } from '../core/keyboard-move';
import { contentStartLine, isListText } from '../obsidian/marker';
import { openCard } from './card';
import { isInCardOverlay } from './card-host';
import { isInRepeatPopover } from './card-repeat';
import { isInDateSelector } from './date-selector';
import { deleteHeadingAt, deleteItemAt, deleteTextAt } from './delete';
import { isTextField, targetOf } from './dom';
import { GALLERY_TILE_CLASS } from './gallery-tile';
import { openHeadingField } from './heading-field';
import type { PrinceListView } from './list-view';
import { openRowMenuAt } from './menus';
import { queueDrop, shownRows } from './move';
import { ownClosest } from './own-rows';
import { HEADING_CLASS, ITEM_CLASS, lineOf, TEXT_CLASS } from './render-list';
import { focusRowAt, focusRowOrFallback, NAV_ROW_SELECTOR, scrollRowOnNextRedraw, shownNavRows } from './row-focus';
import { duplicateSection } from './section-clip-actions';
import { clearSelection, selectAllShown } from './select';
import { deleteSelection, duplicateItems, duplicateText, toggleSelectionTick } from './selection-menu';
import { isInTagsPopover } from './tags-popover';
import { openTextEditor } from './text-editor';
import { queueTick } from './tick';

/** Handles row-level keyboard navigation and actions when focus is on a shown row or the list container. */
export function handleRowKeyDown(view: PrinceListView, evt: KeyboardEvent): boolean {
	if (evt.isComposing || !isListText(view.text) || view.shownMenu || view.addMenu?.isOpen()) return false;
	const target = targetOf(evt);
	if (!target || isBlockedTarget(view, target)) return false;
	const rowEl = ownClosest(view.listScrollEl, target, NAV_ROW_SELECTOR);
	if (!rowEl && target !== view.listScrollEl) return false;
	const rowLine = rowEl ? lineOf(rowEl) : null;
	const actionRow =
		view.selection.size > 0
			? rowEl && rowLine !== null && view.selection.has(rowLine)
				? rowEl
				: activeSelectedRow(view)
			: rowEl;

	if (isContextMenuKey(evt)) {
		if (!actionRow) return false;
		evt.preventDefault();
		return openRowMenuAt(view, actionRow);
	}
	if (isAltMoveKey(evt, Boolean(view.isGallery?.()))) {
		if (!actionRow) return false;
		const direction: -1 | 1 = evt.key === 'ArrowUp' || evt.key === 'ArrowLeft' ? -1 : 1;
		return moveRowByKey(view, actionRow, evt, direction);
	}
	if (!isUnmodified(evt)) return false;

	if (evt.key === 'ArrowDown' || evt.key === 'ArrowUp') {
		const step: -1 | 1 = evt.key === 'ArrowDown' ? 1 : -1;
		if (rowEl?.hasClass(GALLERY_TILE_CLASS)) return moveGalleryVertical(view, rowEl, evt, step);
		return moveFocusStep(view, rowEl, evt, step);
	}
	if (evt.key === 'Home' || evt.key === 'End') {
		return moveFocusEdge(view, evt, evt.key === 'Home' ? 'first' : 'last');
	}
	if (evt.key === ' ') return actionRow ? spaceOnRow(view, actionRow, evt) : false;
	if (evt.key === 'Backspace' || evt.key === 'Delete') return actionRow ? deleteByKey(view, actionRow, evt) : false;
	if (!rowEl) return false;

	if (evt.key === 'ArrowLeft' || evt.key === 'ArrowRight') {
		if (rowEl.hasClass(GALLERY_TILE_CLASS)) return moveFocusStep(view, rowEl, evt, evt.key === 'ArrowRight' ? 1 : -1);
		return toggleHeadingCollapseByArrow(view, rowEl, evt, evt.key === 'ArrowRight');
	}
	if (evt.key === 'Enter') return activateRow(view, rowEl, target, evt);
	return false;
}

/** Mod+A: selects all shown items and headings when focus is outside fields, cards and editors. */
export function selectAllFromKeyboard(view: PrinceListView, evt: KeyboardEvent): boolean {
	if (!isListText(view.text) || view.shownMenu || view.addMenu?.isOpen() || evt.isComposing) return true;
	const target = targetOf(evt);
	if (target && (!view.contentEl.contains(target) || isBlockedTarget(view, target))) return true;
	if (!selectAllShown(view, false)) return true;
	const active = view.activeRow?.line;
	const targetLine = active !== null && active !== undefined && view.selection.has(active) ? active : view.selection.anchor;
	focusRowOrFallback(view, targetLine, 0, false);
	return false;
}

/** Mod+D: duplicates the focused item, text block, section (when a heading is focused), or selection when focus is outside fields and editors. */
export function duplicateFromKeyboard(view: PrinceListView, evt: KeyboardEvent): boolean {
	if (!isListText(view.text) || view.shownMenu || view.addMenu?.isOpen() || evt.isComposing) return true;
	const target = targetOf(evt);
	if (!target || !view.contentEl.contains(target) || isBlockedTarget(view, target)) return true;
	if (view.selection.size > 0) {
		const rows = view.selection.lines();
		const state = groupState(view.text, contentStartLine(view.text), rows);
		if (state.headings > 0 || state.items === 0) return true;
		duplicateItems(view, rows);
		return false;
	}
	const rowEl = ownClosest(view.listScrollEl, target, NAV_ROW_SELECTOR);
	const line = rowEl ? lineOf(rowEl) : null;
	if (!rowEl || line === null) return true;
	if (rowEl.hasClass(ITEM_CLASS)) {
		duplicateItems(view, [line]);
		return false;
	}
	if (rowEl.hasClass(TEXT_CLASS)) {
		duplicateText(view, line);
		return false;
	}
	if (rowEl.hasClass(HEADING_CLASS)) {
		duplicateSection(view, line);
		return false;
	}
	return true;
}

function activeSelectedRow(view: PrinceListView): HTMLElement | null {
	if (view.selection.size === 0) return null;
	const rows = shownNavRows(view);
	const candidates = [view.activeRow?.line, view.selection.farEndLine, view.selection.anchor, ...view.selection.lines()];
	for (const line of candidates) {
		if (line === null || line === undefined || !view.selection.has(line)) continue;
		const found = rows.find((el) => lineOf(el) === line);
		if (found) return found;
	}
	return null;
}

function moveFocusStep(view: PrinceListView, current: HTMLElement | null, evt: KeyboardEvent, step: -1 | 1): boolean {
	const rows = shownNavRows(view);
	if (rows.length === 0) return false;
	evt.preventDefault();
	let next: HTMLElement;
	if (current) {
		const idx = rows.indexOf(current);
		const nextIdx = Math.min(rows.length - 1, Math.max(0, idx + step));
		next = rows[nextIdx] as HTMLElement;
	} else {
		const fromLine = view.selection.farEndLine ?? view.selection.anchor;
		const fromEl = fromLine === null ? undefined : rows.find((el) => lineOf(el) === fromLine);
		next = fromEl ?? (step === 1 ? (rows[0] as HTMLElement) : (rows[rows.length - 1] as HTMLElement));
	}
	focusMovedRow(view, next);
	return true;
}

function moveFocusEdge(view: PrinceListView, evt: KeyboardEvent, edge: 'first' | 'last'): boolean {
	const rows = shownNavRows(view);
	if (rows.length === 0) return false;
	evt.preventDefault();
	focusMovedRow(view, edge === 'first' ? (rows[0] as HTMLElement) : (rows[rows.length - 1] as HTMLElement));
	return true;
}

function focusMovedRow(view: PrinceListView, row: HTMLElement): void {
	clearSelection(view);
	const line = lineOf(row);
	if (line === null) return;
	if (row.hasClass(ITEM_CLASS) || row.hasClass(HEADING_CLASS)) view.selection.setAnchor(line);
	focusRowAt(view, line, true);
}

function toggleHeadingCollapseByArrow(view: PrinceListView, rowEl: HTMLElement, evt: KeyboardEvent, expand: boolean): boolean {
	if (view.selection.size > 1 || !rowEl.hasClass(HEADING_CLASS)) return false;
	const line = lineOf(rowEl);
	if (line === null) return false;
	const collapsed = view.collapsed.lines().has(line);
	if (expand && !collapsed) return false;
	if (!expand && collapsed) return false;
	evt.preventDefault();
	view.collapsed.toggle(line);
	view.render();
	return true;
}

function activateRow(view: PrinceListView, rowEl: HTMLElement, target: HTMLElement, evt: KeyboardEvent): boolean {
	if (target.closest('a, button')) return false;
	const line = lineOf(rowEl);
	if (line === null) return false;
	evt.preventDefault();
	if (view.selection.size > 1) return true;
	if (rowEl.hasClass(ITEM_CLASS)) openCard(view, line, true);
	else if (rowEl.hasClass(HEADING_CLASS)) openHeadingField(view, line);
	else if (rowEl.hasClass(TEXT_CLASS)) openTextEditor(view, rowEl);
	return true;
}

function spaceOnRow(view: PrinceListView, rowEl: HTMLElement, evt: KeyboardEvent): boolean {
	const line = lineOf(rowEl);
	if (line === null) return false;
	evt.preventDefault();
	if (view.selection.size > 0) {
		toggleSelectionTick(view);
		return true;
	}
	if (rowEl.hasClass(ITEM_CLASS)) {
		queueTick(view, rowEl);
	} else if (rowEl.hasClass(HEADING_CLASS)) {
		view.collapsed.toggle(line);
		view.render();
	}
	return true;
}

function moveRowByKey(view: PrinceListView, rowEl: HTMLElement, evt: KeyboardEvent, direction: -1 | 1): boolean {
	const line = lineOf(rowEl);
	if (line === null) return false;
	evt.preventDefault();
	if (view.sortBy && view.sortBy !== 'none') {
		new Notice('Clear sort to reorder items.');
		return true;
	}
	const shown = shownRows(view.listScrollEl);
	const selected = view.selection.linesWith(line) ?? [];
	const drop = keyboardStepDrop(shown, line, selected, direction);
	if (drop) {
		scrollRowOnNextRedraw(view);
		queueDrop(view, line, drop);
	}
	return true;
}

function deleteByKey(view: PrinceListView, rowEl: HTMLElement, evt: KeyboardEvent): boolean {
	const line = lineOf(rowEl);
	if (line === null) return false;
	evt.preventDefault();
	if (view.selection.size > 0) {
		deleteSelection(view);
	} else if (rowEl.hasClass(ITEM_CLASS)) {
		deleteItemAt(view, line);
	} else if (rowEl.hasClass(HEADING_CLASS)) {
		deleteHeadingAt(view, line);
	} else if (rowEl.hasClass(TEXT_CLASS)) {
		deleteTextAt(view, line);
	}
	return true;
}

function isBlockedTarget(view: PrinceListView, target: HTMLElement): boolean {
	if (isTextField(target)) return true;
	if (view.card?.overlay?.isConnected || isInCardOverlay(view.card, target)) return true;
	if (view.textEditor?.el.contains(target)) return true;
	if (view.headingField?.el.contains(target)) return true;
	if (isInDateSelector(view, target) || isInRepeatPopover(view, target) || isInTagsPopover(view, target)) return true;
	return false;
}

function isUnmodified(evt: KeyboardEvent): boolean {
	return !evt.ctrlKey && !evt.metaKey && !evt.altKey && !evt.shiftKey;
}

function moveGalleryVertical(view: PrinceListView, current: HTMLElement, evt: KeyboardEvent, step: -1 | 1): boolean {
	const rows = shownNavRows(view);
	const idx = rows.indexOf(current);
	if (idx === -1) return false;
	evt.preventDefault();
	const currentRect = current.getBoundingClientRect();
	const currentCenter = currentRect.left + currentRect.width / 2;
	const grid = current.parentElement;
	const sameGridTiles = rows.filter((el) => el.parentElement === grid && el.hasClass(GALLERY_TILE_CLASS));
	const candidates = sameGridTiles.filter((el) => {
		const rect = el.getBoundingClientRect();
		return step === 1 ? rect.top > currentRect.top + 4 : rect.top < currentRect.top - 4;
	});
	if (candidates.length === 0) {
		const firstInGrid = rows.indexOf(sameGridTiles[0] as HTMLElement);
		const lastInGrid = rows.indexOf(sameGridTiles[sameGridTiles.length - 1] as HTMLElement);
		const targetIdx = step === 1 ? lastInGrid + 1 : firstInGrid - 1;
		focusMovedRow(view, targetIdx >= 0 && targetIdx < rows.length ? (rows[targetIdx] as HTMLElement) : current);
		return true;
	}
	const firstCandidate = candidates[0] as HTMLElement;
	const targetRowTop = candidates.reduce((best, el) => {
		const top = el.getBoundingClientRect().top;
		return step === 1 ? Math.min(best, top) : Math.max(best, top);
	}, firstCandidate.getBoundingClientRect().top);
	const targetRow = candidates.filter((el) => Math.abs(el.getBoundingClientRect().top - targetRowTop) <= 4);
	let best = targetRow[0] as HTMLElement;
	let bestDist = Infinity;
	for (const el of targetRow) {
		const rect = el.getBoundingClientRect();
		const dist = Math.abs(rect.left + rect.width / 2 - currentCenter);
		if (dist < bestDist) {
			best = el;
			bestDist = dist;
		}
	}
	focusMovedRow(view, best);
	return true;
}

function isAltMoveKey(evt: KeyboardEvent, gallery: boolean): boolean {
	if (!evt.altKey || evt.ctrlKey || evt.metaKey || evt.shiftKey) return false;
	if (evt.key === 'ArrowUp' || evt.key === 'ArrowDown') return true;
	return gallery && (evt.key === 'ArrowLeft' || evt.key === 'ArrowRight');
}

function isContextMenuKey(evt: KeyboardEvent): boolean {
	if (evt.key === 'ContextMenu') return true;
	return evt.key === 'F10' && evt.shiftKey && !evt.ctrlKey && !evt.metaKey && !evt.altKey;
}
