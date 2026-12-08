import { getItemNotes, notesStartLine } from '../core/edit-items';
import { listNoteStartLine } from '../core/edit-list-note';
import type { TrackedLine, Typed } from '../core/editing';
import type { NotesChange } from '../core/notes-lines';
import type { NotesVisit } from '../core/notes-visit';
import { itemAt, textBlockAt } from '../core/parse';
import type { Card } from './card';
import type { CardHost } from './card-host';
import { closeListNote, visitListNote, warnListNote } from './fields';
import type { PrinceListView } from './list-view';
import { closeTextEditor, warnText } from './text-editor';

/** The notes an editor holds: the open card's, the list note or a text. */
export interface NotesSource {
	kind: NotesVisit['notes'];
	/** The notes as parsed, without their indent, and their first line; null once they're gone. */
	read(): { markdown: string; start: number } | null;
	/** Starts a visit to the notes and returns their text, or null once they're gone. */
	open(): string | null;
	/** The visit's own lines as the editor holds them, or null outside a visit. */
	visitText(): string | null;
	/** The file line of the visit's first editor line, or null outside a visit. */
	visitStart(): number | null;
	/** Whether the visit's notes can take `change`. It changes nothing. */
	fits(change: NotesChange): boolean;
	/** Saves `change` to the visit's notes. */
	save(change: NotesChange): Typed;
	/** Ends the visit, with focus going to `focusing`, which a redraw keeps in place. */
	close(focusing: Element | null): void;
	/** The unit Tab indents the notes by. */
	indentUnit(): string;
}

export function cardNotesSource(view: CardHost, card: Card): NotesSource {
	return {
		kind: 'item',
		read: () => {
			const { lines, model } = view.parse();
			const item = card.lostAt === null && view.selected !== null ? itemAt(model, view.selected) : undefined;
			return item ? { markdown: getItemNotes(lines, item), start: notesStartLine(lines, item) } : null;
		},
		open: () => view.editing.openNotes('item'),
		visitText: () => view.editing.visitText(),
		visitStart: () => view.editing.notesPieceRange()?.start ?? null,
		fits: (change) => view.editing.notesChangeFits(change),
		save: (change) => view.editing.saveNotes(change),
		close: () => view.editing.closeNotes(),
		indentUnit: () => view.editing.notesIndentUnit('item'),
	};
}

/**
 * The list note, from its first line with text. A save shows the note's warnings, and leaving it draws
 * the whole list again once one showed (closeListNote).
 */
export function listNoteSource(view: PrinceListView): NotesSource {
	return {
		kind: 'listNote',
		read: () => {
			const { lines, model } = view.parse();
			const start = listNoteStartLine(lines, model);
			const markdown = lines
				.slice(start, model.listNote.end)
				.map((line) => line.text)
				.join('\n');
			return { markdown, start };
		},
		open: () => visitListNote(view),
		visitText: () => view.editing.visitText(),
		visitStart: () => view.editing.listNoteRange()?.start ?? null,
		fits: (change) => view.editing.notesChangeFits(change),
		save: (change) => {
			const typed = view.editing.saveListNote(change);
			if (!('edit' in typed)) return typed;
			warnListNote(view, typed.note);
			return { edit: typed.edit };
		},
		close: (focusing) => closeListNote(view, focusing),
		indentUnit: () => view.editing.notesIndentUnit('listNote'),
	};
}

/**
 * The text that starts on line `at`, or a new text, with `at` null, until its first save writes it.
 * A save shows the text's warning, and leaving it for elsewhere in the view closes its editor
 * (closeTextEditor). Focus leaving the view keeps the visit, as moving to another window does: Add
 * link's search box takes it, and gives it back to put the link in.
 */
export function textSource(view: CardHost, at: TrackedLine): NotesSource {
	return {
		kind: 'text',
		read: () => {
			if (at.line === null) return newText(view);
			const { lines, model } = view.parse();
			const text = textBlockAt(model, at.line);
			if (!text) return null;
			const markdown = lines
				.slice(text.start, text.end)
				.map((line) => line.text)
				.join('\n');
			return { markdown, start: text.start };
		},
		open: () => (at.line === null ? (newText(view)?.markdown ?? null) : view.editing.openText(at.line)),
		visitText: () => view.editing.visitText(),
		visitStart: () => view.editing.textRange()?.start ?? null,
		fits: (change) => view.editing.notesChangeFits(change),
		save: (change) => {
			const typed = view.editing.saveText(change);
			if (!('edit' in typed)) return typed;
			warnText(view, typed.staysText);
			return { edit: typed.edit };
		},
		close: (focusing) => {
			if (!focusing || view.contentEl.contains(focusing)) closeTextEditor(view, focusing);
		},
		indentUnit: () => view.editing.notesIndentUnit('text'),
	};
}

// A new text waiting for its first save: nothing yet, at the line it goes before.
function newText(view: CardHost): { markdown: string; start: number } | null {
	const start = view.editing.newTextLine();
	return start === null ? null : { markdown: '', start };
}
