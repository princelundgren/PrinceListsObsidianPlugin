import type { PrinceListView } from './list-view';
import { ownClosest, ownElements } from './own-rows';

const ITEM_CLASS = 'princelists-item';
const CARD_CLASS = 'princelists-card';
const HEADING_CLASS = 'princelists-heading';
const TEXT_CLASS = 'princelists-text';
const CHECKBOX_CLASS = 'princelists-checkbox';
const COLLAPSE_CLASS = 'princelists-collapse';
const LINE_ATTR = 'data-princelists-line';

/** Every shown item, heading and text block that participates in roving keyboard navigation. */
export const NAV_ROW_SELECTOR = `.${ITEM_CLASS}[${LINE_ATTR}]:not(.${CARD_CLASS}), .${HEADING_CLASS}[${LINE_ATTR}], .${TEXT_CLASS}[${LINE_ATTR}]`;

// Matches rows even after `shiftLines` clears `data-princelists-line` on a deleted row before redraw.
const ANY_ROW_SELECTOR = `.${ITEM_CLASS}:not(.${CARD_CLASS}), .${HEADING_CLASS}, .${TEXT_CLASS}`;

const scrollOnNextRedraw = new WeakSet<PrinceListView>();

export interface RowFocusSnapshot {
	hadFocus: boolean;
	index: number;
}

/** Marks the next redraw to scroll the restored row into view (used after keyboard reordering). */
export function scrollRowOnNextRedraw(view: PrinceListView): void {
	scrollOnNextRedraw.add(view);
}

/** All shown navigable row elements in document order. */
export function shownNavRows(view: PrinceListView): HTMLElement[] {
	return ownElements(view.listScrollEl, NAV_ROW_SELECTOR);
}

/** Index of the nearest shown row at or after `line`, for fallback focus when a row is discarded. */
export function fallbackIndexForLine(view: PrinceListView, line: number | null): number {
	if (line === null) return 0;
	const rows = shownNavRows(view);
	const idx = rows.findIndex((el) => {
		const rowL = rowLine(el);
		return rowL !== null && rowL >= line;
	});
	return idx === -1 ? Math.max(0, rows.length - 1) : idx;
}

/** Updates the tracked active row for roving tabindex without moving focus. */
export function setActiveRow(view: PrinceListView, line: number | null): void {
	if (view.activeRow) view.editing.untrack(view.activeRow);
	view.activeRow = line === null ? null : view.editing.track(line);
}

/** Keeps exactly one shown row at tabindex="0" and inner checkboxes/collapse buttons out of Tab order. */
export function syncRovingTabIndex(view: PrinceListView, preferredEl?: HTMLElement): void {
	const rows = shownNavRows(view);
	if (rows.length === 0) {
		setActiveRow(view, null);
		return;
	}
	const activeEl = preferredEl && rows.includes(preferredEl) ? preferredEl : pickActiveRow(view, rows);
	const activeLine = rowLine(activeEl);
	if (view.activeRow?.line !== activeLine) setActiveRow(view, activeLine);
	for (const row of rows) {
		const isActive = row === activeEl;
		row.setAttr('tabindex', isActive ? '0' : '-1');
		for (const control of ownElements(row, `.${CHECKBOX_CLASS}, .${COLLAPSE_CLASS}`)) {
			control.setAttr('tabindex', '-1');
		}
		for (const link of ownElements(row, 'a')) {
			if (isActive) link.removeAttribute('tabindex');
			else link.setAttr('tabindex', '-1');
		}
	}
}

/** Focuses the shown row on `line`, updating roving tabindex and optionally scrolling it into view. */
export function focusRowAt(view: PrinceListView, line: number, scroll = true): boolean {
	const row = shownNavRows(view).find((el) => rowLine(el) === line);
	if (!row) return false;
	setActiveRow(view, line);
	syncRovingTabIndex(view, row);
	row.focus({ preventScroll: true });
	if (scroll && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
	return true;
}

/** Focuses the shown row on `line`, or the nearest remaining row if `line` is gone, else the list container. */
export function focusRowOrFallback(view: PrinceListView, line: number | null, fallbackIndex = 0, scroll = false): void {
	if (line !== null && focusRowAt(view, line, scroll)) return;
	const rows = shownNavRows(view);
	if (rows.length === 0) {
		view.listScrollEl.focus({ preventScroll: true });
		return;
	}
	const target = rows[Math.min(Math.max(0, fallbackIndex), rows.length - 1)] as HTMLElement;
	const targetLine = rowLine(target);
	if (targetLine !== null) focusRowAt(view, targetLine, scroll);
}

/** Captures whether a navigable row held focus before a redraw so it can be restored afterwards. */
export function captureRowFocus(view: PrinceListView): RowFocusSnapshot {
	const active = view.contentEl.doc.activeElement;
	const row = active?.instanceOf(HTMLElement) ? ownClosest(view.listScrollEl, active, ANY_ROW_SELECTOR) : null;
	if (!row) return { hadFocus: false, index: -1 };
	const rows = ownElements(view.listScrollEl, ANY_ROW_SELECTOR);
	const line = rowLine(row);
	// Only seed when no tracked line exists yet: ListEditing already mapped `view.activeRow` through
	// the edit's LineMap, while the DOM still holds pre-redraw line attributes.
	if (line !== null && !view.activeRow) setActiveRow(view, line);
	return { hadFocus: true, index: rows.indexOf(row) };
}

/** Restores roving tabindex after a redraw, and re-applies focus if a row held focus before it. */
export function restoreRowFocus(view: PrinceListView, snapshot: RowFocusSnapshot): void {
	const targetLine = view.activeRow?.line ?? null;
	const shouldScroll = scrollOnNextRedraw.delete(view);
	syncRovingTabIndex(view);
	if (!snapshot.hadFocus) return;
	const active = view.contentEl.doc.activeElement;
	if (active?.instanceOf(HTMLElement) && ownClosest(view.listScrollEl, active, NAV_ROW_SELECTOR)) {
		if (shouldScroll && typeof active.scrollIntoView === 'function') active.scrollIntoView({ block: 'nearest' });
		return;
	}
	focusRowOrFallback(view, targetLine, snapshot.index, shouldScroll);
}

function pickActiveRow(view: PrinceListView, rows: readonly HTMLElement[]): HTMLElement {
	const active = view.contentEl.doc.activeElement;
	if (active?.instanceOf(HTMLElement)) {
		const focused = ownClosest(view.listScrollEl, active, NAV_ROW_SELECTOR);
		if (focused && rows.includes(focused)) return focused;
	}
	const tracked = view.activeRow?.line;
	if (tracked !== null && tracked !== undefined) {
		const found = rows.find((row) => rowLine(row) === tracked);
		if (found) return found;
	}
	const anchor = view.selection.anchor;
	if (anchor !== null) {
		const found = rows.find((row) => rowLine(row) === anchor);
		if (found) return found;
	}
	return rows[0] as HTMLElement;
}

function rowLine(el: HTMLElement): number | null {
	const raw = el.getAttribute(LINE_ATTR);
	if (raw === null) return null;
	const parsed = Number(raw);
	return Number.isNaN(parsed) ? null : parsed;
}
