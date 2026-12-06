import { Notice } from 'obsidian';
import { headingText } from '../core/display';
import { planHeadingRemoval, saveHeadingName, type HeadingFieldStart, type HeadingSave } from '../core/heading-field';
import { planHeadingInsert, type HeadingPlace } from '../core/list-actions';
import { contentStartLine } from '../obsidian/marker';
import { whileAdding } from './add-button';
import { addCollapseArrow } from './collapse';
import { fitHeight } from './dom';
import { FIELD_CLASS } from './fields';
import { fallbackIndexForLine, focusRowOrFallback, syncRovingTabIndex } from './row-focus';
import type { PrinceListView } from './list-view';
import { ownElement } from './own-rows';
import { buildHeading, HEADING_CLASS, LINE_ATTR } from './render-list';
import { CHANGED_ELSEWHERE_NOTICE, enqueueAt, writePlanned } from './write';

export const HEADING_FIELD_CLASS = 'princelists-heading-field';
export const NAME_REFUSED_NOTICE = "That name can't be used for this heading.";

/** The open heading field. A new one's heading was added for it, and goes again unless it gets a name. */
export interface HeadingField extends HeadingFieldStart {
	el: HTMLTextAreaElement;
	/** The line it opened on, where a redraw keeps it once its heading is gone. */
	openedAt: number;
	isNew: boolean;
}

// New heading below: an empty heading, then the field on it (spec, "Item actions").
export function addHeading(view: PrinceListView, place: HeadingPlace): void {
	const anchor =
		place === 'top' || place === 'first'
			? null
			: 'afterItem' in place
				? place.afterItem
				: 'afterSection' in place
					? place.afterSection
					: 'underHeading' in place
						? place.underHeading
						: place.afterText;
	whileAdding(view, () => {
		enqueueAt(view, anchor, async (pending) => {
			const added = await writePlanned(view, (text) => {
				const followed = followHeadingPlace(place, pending?.line ?? null);
				return followed ? planHeadingInsert(text, contentStartLine(text), followed) : null;
			});
			if (added) openHeadingField(view, added.line, true);
		});
	});
}

function followHeadingPlace(place: HeadingPlace, line: number | null): HeadingPlace | null {
	if (place === 'top' || place === 'first') return place;
	if (line === null) return null;
	if ('afterItem' in place) return { afterItem: line };
	if ('afterSection' in place) return { afterSection: line };
	if ('underHeading' in place) return { underHeading: line };
	return { afterText: line };
}

// Rename heading, and New heading below once its heading is written: a field in place of the heading
// row, holding the heading's raw content, with the cursor at its end. Its heading's line is tracked
// until the field's write has run.
export function openHeadingField(view: PrinceListView, line: number, isNew = false): void {
	// A field still open saves as on any blur.
	view.headingField?.el.blur();
	const el = createEl('textarea', { cls: [FIELD_CLASS, HEADING_FIELD_CLASS], attr: { rows: 1, placeholder: 'Heading' } });
	const before = headingText(view.lines(), line);
	const field: HeadingField = { el, heading: view.editing.track(line), openedAt: line, before, isNew };
	el.value = field.before;
	view.headingField = field;
	const heading = ownElement(view.contentEl, `.${HEADING_CLASS}[${LINE_ATTR}="${line}"]`);
	if (heading) {
		view.dropBlock(heading);
		heading.replaceWith(el);
	} else {
		view.render();
	}
	fitHeight(el);
	el.focus();
	el.setSelectionRange(el.value.length, el.value.length);
}

// Enter saves, and a name that can't be used keeps the field open. Escape cancels, and the blur that
// follows doesn't save.
export function headingFieldKey(view: PrinceListView, target: HTMLElement, key: 'Enter' | 'Escape'): void {
	const field = view.headingField;
	if (field?.el !== target) return;
	if (key === 'Enter') commit(view, field, true, true);
	else closeField(view, field, null, true);
}

export function headingFieldBlur(view: PrinceListView, target: HTMLElement): void {
	const field = view.headingField;
	if (field?.el === target) commit(view, field, false, false);
}

function commit(view: PrinceListView, field: HeadingField, keepIfRefused: boolean, restoreFocus: boolean): void {
	const name = field.el.value;
	// Decided now, so a refused name can keep the field open; closeField plans the write again later.
	const save = saveHeadingName(view.text, contentStartLine(view.text), field, name);
	tell(save);
	if (save.kind === 'refused' && keepIfRefused) return;
	closeField(view, field, save.kind === 'write' ? name : null, restoreFocus);
}

function tell(save: HeadingSave): void {
	if (save.kind === 'refused') new Notice(NAME_REFUSED_NOTICE);
	else if (save.kind === 'lost') new Notice(CHANGED_ELSEWHERE_NOTICE);
}

// Writes `name`, or, with none, removes a new heading again: a cancel, with no Undo (spec, "Selecting
// and adding"). Both are worked out again on the text as it is when the write's turn comes. The heading
// row comes back once that has landed.
function closeField(view: PrinceListView, field: HeadingField, name: string | null, restoreFocus: boolean): void {
	view.headingField = null;
	if (field.el.doc.activeElement === field.el) field.el.blur();
	if (name === null && !field.isNew) {
		showHeading(view, field, null, false, restoreFocus);
		view.editing.untrack(field.heading);
		return;
	}
	enqueueAt(view, null, async () => {
		try {
			await writeField(view, field, name, restoreFocus);
		} finally {
			view.editing.untrack(field.heading);
		}
	});
}

async function writeField(view: PrinceListView, field: HeadingField, name: string | null, restoreFocus: boolean): Promise<void> {
	if (name === null) {
		const fallback = fallbackIndexForLine(view, field.heading.line ?? field.openedAt);
		const removed = await writePlanned(view, (text) => planHeadingRemoval(text, contentStartLine(text), field));
		if (removed && field.el.isConnected) {
			field.el.remove();
			syncRovingTabIndex(view);
			if (restoreFocus) restoreHeadingFocus(view, null, fallback);
		} else {
			showHeading(view, field, null, removed !== null, restoreFocus);
		}
		return;
	}
	let save: HeadingSave = { kind: 'none' };
	const written = await writePlanned(view, (text) => {
		save = saveHeadingName(text, contentStartLine(text), field, name);
		return save.kind === 'write' ? save : null;
	});
	if (!written) tell(save);
	showHeading(view, field, written?.line ?? null, written !== null, restoreFocus);
}

// The heading row in place of the closed field, as the text now reads. `line` is where a write left the
// heading; otherwise it is the field's tracked line. Without one, or when a redraw has already
// replaced the field after a write, the whole list is drawn again.
function showHeading(view: PrinceListView, field: HeadingField, line: number | null, wrote: boolean, restoreFocus: boolean): void {
	const at = line ?? field.heading.line;
	const fallback = fallbackIndexForLine(view, at ?? field.openedAt);
	if (!field.el.isConnected) {
		if (wrote) view.render();
		if (restoreFocus) restoreHeadingFocus(view, at, fallback);
		return;
	}
	const lines = view.lines();
	if (at === null || !view.parse().model.sections.some((section) => section.headingLine === at)) {
		view.render();
		if (restoreFocus) restoreHeadingFocus(view, at, fallback);
		return;
	}
	const headingEl = buildHeading(view, view.sourcePath, { line: at, text: headingText(lines, at) }, view.blocks);
	addCollapseArrow(headingEl, view.collapsed.lines().has(at));
	field.el.replaceWith(headingEl);
	syncRovingTabIndex(view);
	if (restoreFocus) restoreHeadingFocus(view, at, fallback);
}

function restoreHeadingFocus(view: PrinceListView, line: number | null, fallback: number): void {
	const doc = view.contentEl.doc;
	const active = doc.activeElement;
	const fellBack = !active || !active.isConnected || active === doc.body || active === view.listScrollEl;
	if (!fellBack) return;
	focusRowOrFallback(view, line, fallback, false);
}
