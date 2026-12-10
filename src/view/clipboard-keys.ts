import { groupState } from '../core/group-edits';
import { placesBelow } from '../core/group-menu';
import type { PastePlace } from '../core/paste';
import { contentStartLine, isListText } from '../obsidian/marker';
import { isInCardOverlay } from './card-host';
import { isInRepeatPopover } from './card-repeat';
import { copyItems, copyTextBlock, cutItems, cutTextBlock, pasteAt } from './clipboard-actions';
import { copySection, cutSection } from './section-clip-actions';
import { isInDateSelector } from './date-selector';
import { isTextField, targetOf } from './dom';
import type { PrinceListView } from './list-view';
import { shownRows } from './move';
import { ownClosest } from './own-rows';
import { HEADING_CLASS, ITEM_CLASS, lineOf, TEXT_CLASS } from './render-list';
import { fallbackIndexForLine, focusRowOrFallback, NAV_ROW_SELECTOR } from './row-focus';
import { isInTagsPopover } from './tags-popover';

/** Mod+C: copies the focused item, text block, section (when a heading is focused), or multi-selection of items. */
export function copyFromKeyboard(view: PrinceListView, evt: KeyboardEvent): boolean {
	const sel = view.contentEl.win.getSelection();
	if (sel && !sel.isCollapsed) return true;
	const target = clipboardKeyTarget(view, evt);
	if (!target) return true;
	if (view.selection.size > 0) {
		const rows = view.selection.lines();
		const state = groupState(view.text, contentStartLine(view.text), rows);
		if (state.headings > 0 || state.items === 0) return true;
		void copyItems(view, rows);
		return false;
	}
	const rowEl = ownClosest(view.listScrollEl, target, NAV_ROW_SELECTOR);
	const line = rowEl ? lineOf(rowEl) : null;
	if (!rowEl || line === null) return true;
	if (rowEl.hasClass(ITEM_CLASS)) {
		void copyItems(view, [line]);
		return false;
	}
	if (rowEl.hasClass(TEXT_CLASS)) {
		void copyTextBlock(view, line);
		return false;
	}
	if (rowEl.hasClass(HEADING_CLASS)) {
		void copySection(view, line);
		return false;
	}
	return true;
}

/** Mod+X: cuts the focused item, text block, section (when a heading is focused), or multi-selection of items. */
export function cutFromKeyboard(view: PrinceListView, evt: KeyboardEvent): boolean {
	const target = clipboardKeyTarget(view, evt);
	if (!target) return true;
	if (view.selection.size > 0) {
		const rows = view.selection.lines();
		const state = groupState(view.text, contentStartLine(view.text), rows);
		if (state.headings > 0 || state.items === 0) return true;
		const fallback = fallbackIndexForLine(view, rows[0] ?? null);
		void cutItems(view, rows, {
			clearSelection: true,
			onCut: () => focusRowOrFallback(view, null, fallback, true),
		});
		return false;
	}
	const rowEl = ownClosest(view.listScrollEl, target, NAV_ROW_SELECTOR);
	const line = rowEl ? lineOf(rowEl) : null;
	if (!rowEl || line === null) return true;
	const fallback = fallbackIndexForLine(view, line);
	const onCut = () => focusRowOrFallback(view, null, fallback, true);
	if (rowEl.hasClass(ITEM_CLASS)) {
		void cutItems(view, [line], { onCut });
		return false;
	}
	if (rowEl.hasClass(TEXT_CLASS)) {
		void cutTextBlock(view, line, { onCut });
		return false;
	}
	if (rowEl.hasClass(HEADING_CLASS)) {
		void cutSection(view, line, { onCut });
		return false;
	}
	return true;
}

/** Mod+V: pastes from the clipboard at the focused row, selection, or top of the list. */
export function pasteFromKeyboard(view: PrinceListView, evt: KeyboardEvent): boolean {
	const target = clipboardKeyTarget(view, evt);
	if (!target) return true;
	const pasteWithFocus = (place: PastePlace, anchorLine: number | null, clearSelection = false) => {
		const fallback = fallbackIndexForLine(view, anchorLine);
		void pasteAt(view, place, {
			clearSelection,
			onPasted: (firstLine) => focusRowOrFallback(view, firstLine, fallback, true),
		});
	};
	if (view.selection.size > 0) {
		const rows = view.selection.lines();
		const places = placesBelow(shownRows(view.selectionRowsEl), rows);
		if (!places) return true;
		pasteWithFocus(places.item, rows[rows.length - 1] ?? null, true);
		return false;
	}
	const rowEl = ownClosest(view.listScrollEl, target, NAV_ROW_SELECTOR);
	if (!rowEl && target !== view.listScrollEl) return true;
	const line = rowEl ? lineOf(rowEl) : null;
	if (rowEl && line !== null) {
		if (rowEl.hasClass(ITEM_CLASS)) {
			pasteWithFocus({ after: line }, line);
			return false;
		}
		if (rowEl.hasClass(HEADING_CLASS)) {
			pasteWithFocus({ firstUnder: line }, line);
			return false;
		}
		if (rowEl.hasClass(TEXT_CLASS)) {
			pasteWithFocus({ afterText: line }, line);
			return false;
		}
	}
	pasteWithFocus('first', null);
	return false;
}

function clipboardKeyTarget(view: PrinceListView, evt: KeyboardEvent): HTMLElement | null {
	if (!isListText(view.text) || view.shownMenu || view.addMenu?.isOpen() || evt.isComposing) return null;
	const target = targetOf(evt);
	if (!target || !view.contentEl.contains(target)) return null;
	if (
		isTextField(target) ||
		view.card?.el.contains(target) ||
		view.card?.overlay?.isConnected ||
		isInCardOverlay(view.card, target) ||
		view.textEditor?.el.contains(target) ||
		view.headingField?.el.contains(target) ||
		isInDateSelector(view, target) ||
		isInRepeatPopover(view, target) ||
		isInTagsPopover(view, target)
	) {
		return null;
	}
	return target;
}
