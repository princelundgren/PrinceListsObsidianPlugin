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

export interface RowFocusSnapshot {
	hadFocus: boolean;
	index: number;
}

/** All shown navigable row elements in document order. */
export function shownNavRows(view: PrinceListView): HTMLElement[] {
	return ownElements(view.listScrollEl, NAV_ROW_SELECTOR);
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
		for (const control of row.querySelectorAll<HTMLElement>(`.${CHECKBOX_CLASS}, .${COLLAPSE_CLASS}`)) {
			control.setAttr('tabindex', '-1');
		}
		for (const link of row.querySelectorAll<HTMLElement>('a')) {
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
	row.focus({ preventScroll: !scroll });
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
	const row = active?.instanceOf(HTMLElement) ? ownClosest(view.listScrollEl, active, NAV_ROW_SELECTOR) : null;
	if (!row) return { hadFocus: false, index: -1 };
	const rows = shownNavRows(view);
	const line = rowLine(row);
	if (line !== null && view.activeRow?.line !== line) setActiveRow(view, line);
	return { hadFocus: true, index: rows.indexOf(row) };
}

/** Restores roving tabindex after a redraw, and re-applies focus if a row held focus before it. */
export function restoreRowFocus(view: PrinceListView, snapshot: RowFocusSnapshot): void {
	const targetLine = view.activeRow?.line ?? null;
	syncRovingTabIndex(view);
	if (!snapshot.hadFocus) return;
	const active = view.contentEl.doc.activeElement;
	if (active?.instanceOf(HTMLElement) && ownClosest(view.listScrollEl, active, NAV_ROW_SELECTOR)) return;
	focusRowOrFallback(view, targetLine, snapshot.index, false);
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
