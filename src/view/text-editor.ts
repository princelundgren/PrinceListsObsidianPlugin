import type { EditorView } from '@codemirror/view';
import { sectionHeadingOf } from '../core/collapsed';
import type { TrackedLine } from '../core/editing';
import { placeAnchor, placeOn, type TextPlace } from '../core/text-actions';
import { closeCard } from './card';
import { handleTyped } from './list-follow';
import type { PrinceListView } from './list-view';
import { showNotesEditor } from './notes-editor';
import { textSource } from './notes-source';
import { lineOf, type FieldPlace } from './render-list';

export const TEXT_EDITOR_CLASS = 'princelists-text-editor';
/** The icon of New text and New text below. */
export const TEXT_ICON = 'pilcrow';

/** The open text's editor, in place of the drawn text, with its warning under it. */
export interface TextEditor {
	el: HTMLElement;
	editor: EditorView;
	/** The text's first line, followed through edits until the editor closes; null until a new text's first save. */
	at: TrackedLine;
	warning: HTMLElement;
}

/**
 * Opens the notes editor on the drawn text `textEl` in its place, with the caret at its end, closing
 * an open card and any other text's editor first (text design, "Editing").
 */
export function openTextEditor(view: PrinceListView, textEl: HTMLElement): void {
	closeCard(view);
	closeTextEditor(view, null);
	// Either can draw the list again, which keeps a drawn text that still shows, on its line now.
	const line = lineOf(textEl);
	if (line === null || !textEl.isConnected) return;
	const el = createDiv({ cls: TEXT_EDITOR_CLASS });
	view.dropBlock(textEl);
	textEl.replaceWith(el);
	focusEnd(startTextEditor(view, el, view.editing.track(line)));
}

/**
 * New text and New text below: an empty editor at `place`, which writes nothing until something is
 * typed, and closing it empty leaves the file as it was (text design, "Adding and deleting").
 */
export function openNewText(view: PrinceListView, place: TextPlace): void {
	// Either close can write, such as an emptied text's editor deleting its text, which moves the place.
	const anchor = view.editing.track(placeAnchor(place));
	closeCard(view);
	closeTextEditor(view, null);
	view.editing.untrack(anchor);
	if (anchor.line === null) return;
	const moved = placeOn(place, anchor.line);
	const at = view.editing.openNewText(moved);
	if (!at) return;
	// The text lands in the place's section, which opens to show it, as for a new item: the list's menu
	// can add at the end of a collapsed section.
	const heading = sectionHeadingOf(view.parse().model, placeAnchor(moved));
	if (heading !== null) view.collapsed.expand(heading);
	const editor = startTextEditor(view, createDiv({ cls: TEXT_EDITOR_CLASS }), at);
	// The redraw puts the editor at its place, where it can take focus.
	view.render();
	focusEnd(editor);
}

function startTextEditor(view: PrinceListView, el: HTMLElement, at: TrackedLine): EditorView {
	const editor = showNotesEditor(view, textSource(view, at), el);
	const warning = el.createDiv({ cls: 'princelists-field-warning', text: 'When saved, this won\'t be one text: a heading, checkbox, empty line or block ID here changes what it is.' });
	warning.toggle(false);
	view.textEditor = { el, editor, at, warning };
	return editor;
}

function focusEnd(editor: EditorView): void {
	editor.focus();
	editor.dispatch({ selection: { anchor: editor.state.doc.length }, scrollIntoView: true });
}

/** Shows the warning while the text as saved reads as anything but one text. */
export function warnText(view: PrinceListView, staysText: boolean): void {
	const session = view.textEditor;
	if (!session) return;
	session.warning.toggle(!staysText);
}

/**
 * Ends the text's visit and closes its editor: a text left empty goes (ListEditing's closeText), and
 * the list is drawn again, keeping `focusing`, where focus is going.
 */
export function closeTextEditor(view: PrinceListView, focusing: Element | null): void {
	if (!view.textEditor) return;
	const edit = view.editing.closeText();
	if (edit) handleTyped(view, { edit });
	dropTextEditor(view);
	view.render(focusing);
}

/** Closes the text's editor without saving anything more, as when the view closes or shows another file. */
export function dropTextEditor(view: PrinceListView): void {
	const session = view.textEditor;
	if (!session) return;
	view.textEditor = null;
	view.editing.untrack(session.at);
	session.editor.destroy();
	session.el.remove();
}

/**
 * Where a redraw puts the text's editor: a slot for the editor that keeps focus, or the editor itself,
 * before the first row at or after its line, or a new text's place. Without its visit, which an
 * outside change to its lines ends, or its place, it closes.
 */
export function placeTextEditor(view: PrinceListView, kept: HTMLElement | null): (FieldPlace & { keeps: boolean }) | null {
	const session = view.textEditor;
	if (!session) return null;
	const line = view.editing.textRange()?.start ?? view.editing.newTextLine();
	if (line === null) {
		// Ends a new text waiting for its first save; a visit, ended by the outside change, has nothing to close.
		view.editing.closeText();
		dropTextEditor(view);
		return null;
	}
	const keeps = kept === session.el;
	return { el: keeps ? createDiv() : session.el, line, replaces: false, keeps };
}
