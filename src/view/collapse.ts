import { setIcon } from 'obsidian';
import { sectionHeadingOf } from '../core/collapsed';
import type { TrackedLine } from '../core/editing';
import { itemPlaceLine, type ItemPlace } from '../core/list-actions';
import { addHiddenLabel } from './dom';
import type { PrinceListView } from './list-view';

import { COLLAPSE_CLASS } from './row-classes';
export { COLLAPSE_CLASS };
const COLLAPSED_HEADING_CLASS = 'princelists-is-collapsed';

export function addCollapseArrow(headingEl: HTMLElement, collapsed: boolean): void {
	// Named by a hidden label, not aria-label, which Obsidian would show as a tooltip.
	const arrow = headingEl.createEl('button', { cls: COLLAPSE_CLASS, attr: { 'aria-expanded': String(!collapsed) } });
	setIcon(arrow, 'right-triangle');
	addHiddenLabel(arrow, 'Collapse section');
	headingEl.toggleClass(COLLAPSED_HEADING_CLASS, collapsed);
}

// The heading of the section an item added or moved to `place` lands in, or null before the first heading.
export function landingHeadingFor(view: PrinceListView, place: ItemPlace): number | null {
	const line = itemPlaceLine(place);
	return line === null ? null : sectionHeadingOf(view.parse().model, line);
}

// A new item lands in the place's section, so that section opens to show it.
export function expandFor(view: PrinceListView, place: ItemPlace): void {
	const heading = landingHeadingFor(view, place);
	if (heading !== null) view.collapsed.expand(heading);
}

/** Opens the section whose heading `landing` follows, once a move has landed there. */
export function expandLanded(view: PrinceListView, landing: TrackedLine | null): void {
	if (landing && landing.line !== null) view.collapsed.expand(landing.line);
}
