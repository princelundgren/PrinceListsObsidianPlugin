import { history } from '@codemirror/commands';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { indentUnit } from '@codemirror/language';
import { Annotation, Compartment, EditorState, Transaction, type ChangeSpec, type Text } from '@codemirror/state';
import { EditorView, placeholder, ViewPlugin } from '@codemirror/view';
import { htmlToMarkdown, Notice } from 'obsidian';
import { checklistStatusAt } from '../core/checklist';
import { pastedData, pasteSource } from '../core/clipboard';
import { blockBelow } from '../core/note-pieces';
import { changedLines, type NotesChange } from '../core/notes-lines';
import { isBlank } from '../core/parse';
import { notesBoxClick } from './checklist';
import { targetOf } from './dom';
import { buildFormatBar } from './format';
import { handleTyped } from './list-follow';
import type { CardHost } from './card-host';
import { NOTES_DRAWN_CHECKBOX_SELECTOR } from './notes';
import { drawnBlocksField, NOTES_BLOCK_CLASS } from './notes-blocks';
import { notesDrawing } from './notes-drawing';
import { notesFind } from './notes-find';
import { notesKeymap } from './notes-keys';
import { clearSelectedPictures, handlePictureClick, handlePictureMouseDown, handlePicturePointerDown, pictureControlsLifecycle } from './notes-picture-controls';
import type { NotesSource } from './notes-source';
import { clearLastTableForEditor, hasNotesFocus, isTableWidgetEvent, registerNotesVisitClose } from './notes-table';
import { UNSAFE_EDIT_NOTICE } from './write';

export const NOTES_CODEMIRROR_CLASS = 'princelists-notes-codemirror';

const isSync = Annotation.define<true>();
const historySlot = new Compartment();
const lockSlot = new Compartment();
const unitSlot = new Compartment();

// Each editor's sync, for the next redraw's source.
const resyncs = new WeakMap<EditorView, (source: NotesSource) => void>();
// Open editors per host, so a tab moving between windows updates every editor's CodeMirror root.
const openEditors = new WeakMap<CardHost, Set<EditorView>>();

function trackEditorRoot(view: CardHost, editor: EditorView): void {
	let editors = openEditors.get(view);
	if (!editors) {
		const tracked = new Set<EditorView>();
		editors = tracked;
		openEditors.set(view, tracked);
		view.register(
			view.contentEl.onWindowMigrated((win) => {
				for (const open of tracked) {
					if (open.root !== win.document) open.setRoot(win.document);
				}
			}),
		);
		view.register(() => {
			tracked.clear();
			openEditors.delete(view);
		});
	}
	editors.add(editor);
}

/**
 * Creates the notes editor in `area`, showing the notes as parsed, with the format bar under it, or under
 * `barAfter` when given; or,
 * for the editor already there, syncs it to `source`. Each change the editor makes is saved through
 * `source`, and one the list's layout can't take never lands.
 */
export function showNotesEditor(view: CardHost, source: NotesSource, area: HTMLElement, barAfter?: HTMLElement): EditorView {
	const dom = area.querySelector<HTMLElement>(`.${NOTES_CODEMIRROR_CLASS}`);
	const existing = dom ? EditorView.findFromDOM(dom) : null;
	if (existing) {
		if (existing.root !== view.contentEl.doc) existing.setRoot(view.contentEl.doc);
		resyncs.get(existing)?.(source);
		return existing;
	}
	let current = source;
	// Step one's notice that the layout can't take a change shows once per visit.
	let warned = false;
	const openVisit = (): string | null => {
		warned = false;
		return current.open();
	};
	// The visit's own lines while one lasts; with focus and none, a new visit's; otherwise the notes as parsed.
	const sourceText = (editor: EditorView): string | null => {
		if (current.visitStart() !== null) return current.visitText();
		return hasNotesFocus(editor) ? openVisit() : (current.read()?.markdown ?? null);
	};
	const sync = (editor: EditorView): void => {
		const markdown = sourceText(editor);
		if (markdown !== null) syncNotesEditor(editor, markdown);
		syncIndentUnit(editor, current.indentUnit());
	};
	// A change can come without a focus event, as a drop from another app does: it opens the visit it
	// saves in, which ends with the change unless the editor has focus by then.
	let isVisitFromChange = false;
	const blocks = drawnBlocksField(view, view.sourcePath);
	const editor = new EditorView({
		parent: area,
		root: view.contentEl.doc,
		state: EditorState.create({
			doc: current.read()?.markdown ?? '',
			extensions: [
				ViewPlugin.define((viewRef) => ({
					destroy: () => {
						openEditors.get(view)?.delete(viewRef);
						clearLastTableForEditor(viewRef);
					},
				})),
				historySlot.of(history()),
				lockSlot.of([]),
				markdownLanguage,
				unitSlot.of(indentUnit.of(current.indentUnit())),
				notesKeymap(),
				blocks,
				notesDrawing(view, view.sourcePath, blocks),
				pictureControlsLifecycle(),
				notesFind(),
				placeholder(source.kind === 'text' ? 'Text' : 'Notes'),
				EditorView.lineWrapping,
				EditorView.editorAttributes.of({ class: NOTES_CODEMIRROR_CLASS }),
				// A textarea's defaults, which CodeMirror turns off.
				EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on', autocapitalize: 'on', writingsuggestions: 'true' }),
				EditorState.changeFilter.of((tr) => {
					if (!tr.docChanged) return true;
					if (current.visitStart() === null) {
						isVisitFromChange = true;
						// The notes changed since the editor last showed them: the sync after the change shows them,
						// and ends the visit there: ending the list note's can draw the list, syncing inside this transaction.
						if (openVisit() !== tr.startState.doc.toString()) return false;
					}
					const change = changedLines(tr.startState.doc.toString(), tr.newDoc.toString());
					if (!change || current.fits(change)) return true;
					if (!warned) new Notice(UNSAFE_EDIT_NOTICE);
					warned = true;
					return false;
				}),
				// From the DOM's own focus and blur, which come before any keystroke: CodeMirror's
				// focusChangeEffect can come after the first one.
				EditorView.domEventHandlers({
					focus: (_evt, editor) => sync(editor),
					blur: (evt, editor) => {
						// Moving to another window or app keeps the visit, and focus comes back to it.
						if (!editor.dom.doc.hasFocus()) return;
						clearSelectedPictures(editor);
						// FocusEvent types it as an EventTarget; between elements it is an Element or null.
						const related = evt.relatedTarget as Node | null;
						if (isTableWidgetEvent(editor, related)) return;
						current.close(related?.instanceOf(HTMLElement) ? related : null);
						sync(editor);
					},
					pointerdown: (evt, editor) => handlePicturePointerDown(view, evt, editor),
					// A drawn link follows on its click, through the view's own listener, as in Live Preview, and
					// a box ticks on its own: the caret stays where it was, and a phone's keyboard stays down. So
					// does a button that Obsidian's renderer draws in a block, such as a code block's copy button.
					// Elsewhere on a drawn block, the caret goes to its start, which shows its Markdown. A plain
					// main-button press on a list block's item doesn't come here: it is the block's
					// (BlockWidget.ignoreEvent).
					mousedown: (evt, editor) => {
						if (handlePictureMouseDown(evt, editor)) return true;
						const target = targetOf(evt);
						if (target?.closest(`a, .${NOTES_BLOCK_CLASS} button, ${NOTES_DRAWN_CHECKBOX_SELECTOR}`)) {
							evt.preventDefault();
							return true;
						}
						// Windows opens the context menu on release, after a focus would have shown this Markdown.
						if (evt.button !== 0 && target?.closest(`.${NOTES_BLOCK_CLASS}`)) {
							evt.preventDefault();
							return true;
						}
						const block = target?.closest(`.${NOTES_BLOCK_CLASS}`);
						// A plain press of the main button only: Shift extends the selection and Mod adds a cursor, as
						// anywhere in the editor.
						if (!block || evt.shiftKey || evt.ctrlKey || evt.metaKey || evt.altKey) return false;
						evt.preventDefault();
						editor.dispatch({ selection: { anchor: editor.posAtDOM(block) } });
						editor.focus();
						return true;
					},
					// During a visit, a tick is the editor's own change, in its history, and changes only the
					// status, so the caret stays; outside one, it's the list's.
					click: (evt, editor) => {
						if (handlePictureClick(view, evt, editor)) return true;
						const box = targetOf(evt)?.closest<HTMLInputElement>(NOTES_DRAWN_CHECKBOX_SELECTOR);
						if (!box) return false;
						evt.preventDefault();
						const line = editor.state.doc.lineAt(editor.posAtDOM(box));
						const at = checklistStatusAt(line.text);
						if (at === null) return true;
						if (editor.hasFocus || current.visitStart() !== null) {
							const status = line.text[at] === ' ' ? 'x' : ' ';
							editor.dispatch({ changes: { from: line.from + at, to: line.from + at + 1, insert: status }, userEvent: 'input' });
						} else {
							notesBoxClick(view, current, editor.state.doc.toString(), line.number - 1);
						}
						return true;
					},
					// A file is never text in the notes: pictures go through the view's own listeners.
					paste: (evt, editor) => pasteAsMarkdown(evt, editor) || leavesPasteToPictures(evt),
					drop: (evt) => (evt.dataTransfer?.files.length ?? 0) > 0,
				}),
			],
		}),
		// A save that is lost or refused syncs the editor, which an update listener can't do, and so does
		// one that added lines the editor doesn't hold.
		dispatchTransactions: (trs, editor) => {
			editor.update(trs);
			const changes = trs.filter((tr) => tr.docChanged && !tr.annotation(isSync));
			for (const tr of changes) {
				const change = changedLines(tr.startState.doc.toString(), tr.state.doc.toString());
				if (!change) continue;
				const typed = current.save(change);
				handleTyped(view, typed);
				if ('edit' in typed) {
					const added = addedLines(tr.state.doc.toString(), current.visitText());
					if (!added) continue;
					// Later changes in the same batch don't count the added lines, so they go as a refused one does.
					if (tr.state.doc.eq(editor.state.doc)) showAddedLines(editor, added);
					else sync(editor);
					break;
				}
				sync(editor);
				break;
			}
			if (!isVisitFromChange) return;
			isVisitFromChange = false;
			if (!hasNotesFocus(editor)) current.close(null);
			sync(editor);
		},
	});
	registerNotesVisitClose(editor, (related) => {
		current.close(related);
		sync(editor);
	});
	trackEditorRoot(view, editor);
	resyncs.set(editor, (next) => {
		current = next;
		sync(editor);
	});
	buildFormatBar(barAfter ?? editor.dom);
	return editor;
}

/**
 * Shows `markdown` in the editor, unless it already holds it, as a change its selection maps through.
 * A sync is never saved, and it clears the editor's history, so its undo never takes back a change
 * the editor didn't make.
 */
export function syncNotesEditor(editor: EditorView, markdown: string): void {
	const { doc } = editor.state;
	const change = changedLines(doc.toString(), markdown);
	if (!change) return;
	editor.dispatch({ changes: lineChange(doc, change), annotations: [isSync.of(true), Transaction.addToHistory.of(false)], filter: false });
	// Both in one transaction would leave the history in place.
	editor.dispatch({ effects: historySlot.reconfigure([]) });
	editor.dispatch({ effects: historySlot.reconfigure(history()) });
}

// The empty lines a save added to the lines the editor holds, such as the one that keeps the list
// note's text apart from what followed it, or null when there are none. A line of spaces is saved
// empty, so it counts as held.
function addedLines(held: string, saved: string | null): NotesChange | null {
	if (saved === null) return null;
	const blankEmpty = (text: string) => text.split('\n').map((line) => (isBlank(line) ? '' : line));
	const change = changedLines(blankEmpty(held).join('\n'), blankEmpty(saved).join('\n'));
	return change && change.to === change.from && change.lines.every((line) => line === '') ? change : null;
}

// A caret where they go stays on its own text, below them. Outside the history, so undo takes back
// only what was typed, and as a sync, so it isn't saved again.
function showAddedLines(editor: EditorView, change: NotesChange): void {
	const { state } = editor;
	const changes = state.changes(lineChange(state.doc, change));
	editor.dispatch({ changes, selection: state.selection.map(changes, 1), annotations: [isSync.of(true), Transaction.addToHistory.of(false)], filter: false });
}

// Tab indents by the unit the notes are saved with, which a visit can change.
function syncIndentUnit(editor: EditorView, unit: string): void {
	if (editor.state.facet(indentUnit) !== unit) editor.dispatch({ effects: unitSlot.reconfigure(indentUnit.of(unit)) });
}

/** Takes no more typing: the notes' item is gone, and what the editor holds can only be copied. */
export function lockNotesEditor(editor: EditorView): void {
	editor.dispatch({ effects: lockSlot.reconfigure(EditorState.readOnly.of(true)) });
}

/**
 * Focuses the editor and adds `block`'s lines as a block of their own below the notes' line `line`
 * (core's blockBelow), with the caret on the empty line under them, so they're drawn at once and saved
 * as typing is. False when the notes didn't take them.
 */
export function addNotesBlock(editor: EditorView, line: number, block: readonly string[]): boolean {
	editor.focus();
	const { doc } = editor.state;
	// A line found before the pictures were saved may be past the end of notes changed since.
	const { change, caret } = blockBelow(doc.toString(), Math.min(line, doc.lines - 1), block);
	const changes = editor.state.changes(lineChange(doc, change));
	const next = changes.apply(doc);
	editor.dispatch({ changes, selection: { anchor: next.line(caret + 1).from }, userEvent: 'input.paste' });
	return editor.state.doc.eq(next);
}

// Lines [from, to) of `doc` become `change.lines`, as character positions.
function lineChange(doc: Text, { from, to, lines }: NotesChange): ChangeSpec {
	const insert = lines.join('\n');
	if (to > from && lines.length > 0) return { from: doc.line(from + 1).from, to: doc.line(to).to, insert };
	if (to > from) return to < doc.lines ? { from: doc.line(from + 1).from, to: doc.line(to + 1).from } : { from: doc.line(from).to, to: doc.length };
	return from < doc.lines ? { from: doc.line(from + 1).from, insert: insert + '\n' } : { from: doc.length, insert: '\n' + insert };
}

// Web or rich text pastes as Markdown, as in a note; CodeMirror's own paste takes only the plain text.
function pasteAsMarkdown(evt: ClipboardEvent, editor: EditorView): boolean {
	if (!evt.clipboardData || editor.state.readOnly) return false;
	const data = pastedData(evt.clipboardData);
	if (pasteSource(data, 'markdown') !== 'html') return false;
	evt.preventDefault();
	editor.dispatch(editor.state.replaceSelection(htmlToMarkdown(data.html)), { userEvent: 'input.paste', scrollIntoView: true });
	return true;
}

function leavesPasteToPictures(evt: ClipboardEvent): boolean {
	const data = evt.clipboardData;
	return !!data && data.files.length > 0 && pasteSource(pastedData(data), 'markdown') === 'pictures';
}
