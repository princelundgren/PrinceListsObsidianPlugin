import { UnsafeEditError } from './edit-check';
import { deleteText } from './edit-texts';
import { moveEdit, type LineRange, type OwnEdit } from './follow';
import { parseItemLine } from './item-line';
import { LineFollowing, type TrackedLine } from './line-following';
import { joinLines, splitLines } from './lines';
import type { NotesChange } from './notes-lines';
import { fitsInVisit, indentUnitFor, openTextVisit, openVisit, saveInVisit, visitText, type NotesVisit } from './notes-visit';
import { isBlank, textBlockAt } from './parse';
import { placeAnchor, placeOn, planTextInsert, textPlaceLine, type TextPlace } from './text-actions';
import { startTitleField, typeTitle } from './title-field';
import { splitStar } from './star';

export type { TrackedLine } from './line-following';

/**
 * What a keystroke did. A refused one wrote nothing, and its change never lands in the editor;
 * `firstRefusal` is true once per session, for the one notice. A lost one wrote nothing because its
 * item or session is gone.
 */
export type Typed = { edit: OwnEdit } | { refused: true; firstRefusal: boolean } | { lost: true };
/** As Typed, with the whole list note as saved, which its warnings check. */
export type TypedListNote = { edit: OwnEdit; note: string } | Exclude<Typed, { edit: OwnEdit }>;
/** As Typed, with whether the text as saved still reads as one text, or is empty; its warning shows when not. */
export type TypedText = { edit: OwnEdit; staysText: boolean } | Exclude<Typed, { edit: OwnEdit }>;

// A new text waiting for its first save: its place, which follows the row it is after or under, and
// the line the view tracks for the text's start.
interface NewText {
	place: TextPlace;
	anchor: TrackedLine;
	start: TrackedLine;
	refused: boolean;
}

// The sessions that edit the view's text: the card's title and notes, the list note, and texts,
// new ones too. LineFollowing keeps their state in step with every edit.
export class ListEditing extends LineFollowing {
	private newText: NewText | null = null;

	override reset(): void {
		super.reset();
		this.newText = null;
	}

	open(titleLine: number): void {
		this.endCard();
		this.selected = titleLine;
	}

	close(): void {
		this.endCard();
		this.selected = null;
	}

	selectedTitle(): string {
		const line = this.selected === null ? undefined : splitLines(this.text)[this.selected];
		return splitStar((line && parseItemLine(line.text)?.title) ?? '').plain;
	}

	focusTitle(): void {
		const line = this.selected === null ? undefined : splitLines(this.text)[this.selected];
		this.title = line ? { field: startTitleField(line.text) } : null;
	}

	blurTitle(): void {
		this.title = null;
	}

	typeTitle(typed: string): Typed {
		const found = this.selectedItem();
		const session = this.title;
		if (!found || !session) return { lost: true };
		const result = typeTitle(found.lines, found.item, session.field, typed);
		session.field = result.field;
		return { edit: this.apply(joinLines(result.lines), found.item.titleLine, 'change', session) };
	}

	/** The lines the visit to the card's notes holds, while one is open. */
	notesPieceRange(): LineRange | null {
		return this.visit?.notes === 'item' ? this.visit.piece.range : null;
	}

	/** The unit Tab indents the card's notes by: the open visit's, else the next one's. The list note's and a text's is the default. */
	notesIndentUnit(notes: NotesVisit['notes']): string {
		if (notes !== 'item') return indentUnitFor('');
		const indent = this.visit?.notes === 'item' ? this.visit.piece.indent : this.selectedItem()?.item.notesIndent;
		return indentUnitFor(indent ?? '');
	}

	closeListNote(): void {
		if (this.visit?.notes === 'listNote') this.visit = null;
	}

	/** The lines the visit to the list note holds, while one is open. */
	listNoteRange(): LineRange | null {
		return this.visit?.notes === 'listNote' ? this.visit.piece.range : null;
	}

	/**
	 * Starts a visit to the text that starts on line `start`, ending any other visit. It returns the
	 * text, or null when no text starts there.
	 */
	openText(start: number): string | null {
		this.endVisit();
		const { lines, model } = this.parse();
		const text = textBlockAt(model, start);
		if (!text) return null;
		this.visit = openTextVisit(text);
		return visitText(lines, this.visit);
	}

	/** The lines the visit to a text holds, while one is open. */
	textRange(): LineRange | null {
		return this.visit?.notes === 'text' ? this.visit.piece.range : null;
	}

	/**
	 * Starts a new text at `place`, ending any other visit. Nothing is written until saveText saves
	 * something typed. Returns the text's first line, null until then and followed after, or null when
	 * the place's line holds no such row.
	 */
	openNewText(place: TextPlace): TrackedLine | null {
		this.endVisit();
		if (textPlaceLine(this.parse().model, place) === null) return null;
		const start = this.track(null);
		this.newText = { place, anchor: this.track(placeAnchor(place)), start, refused: false };
		return start;
	}

	/**
	 * The line a new text waiting for its first save goes before, or null when none waits or its place
	 * is gone.
	 */
	newTextLine(): number | null {
		const place = this.newTextPlace();
		return place && textPlaceLine(this.parse().model, place);
	}

	/**
	 * As saveNotes, for a text, or a new text's first save, after which its visit goes on as one to
	 * that text.
	 */
	saveText(change: NotesChange): TypedText {
		if (this.newText) return this.saveNewText(this.newText, change);
		const typed = this.saveVisit('text', change);
		return 'edit' in typed ? { edit: typed.edit, staysText: this.staysText() } : typed;
	}

	/**
	 * Ends the visit to a text. A text left empty goes, with the empty lines around it, as deleteText
	 * takes them, in the visit's step of the undo; where the blocks around wouldn't read as they did,
	 * the empty lines stay. A new text never saved writes nothing. Returns that delete's edit, if any.
	 */
	closeText(): OwnEdit | null {
		if (this.newText) {
			this.endNewText();
			return null;
		}
		const visit = this.visit;
		if (visit?.notes !== 'text') return null;
		this.visit = null;
		const { start, end } = visit.piece.range;
		if (start !== end) return null;
		const { lines, model } = this.parse();
		let deleted;
		try {
			deleted = deleteText(lines, model, { start, end });
		} catch (error) {
			if (!(error instanceof UnsafeEditError)) throw error;
			return null;
		}
		const next = joinLines(deleted.lines);
		const edit = moveEdit(deleted.moved);
		this.history.typed(visit, this.text, next, edit);
		this.follow(next, edit);
		return edit;
	}

	/**
	 * Starts a visit to the open card's notes or to the list note, ending any other visit. It
	 * returns the notes as parsed, without their indent, or null when the card's item is gone.
	 */
	openNotes(notes: 'item' | 'listNote'): string | null {
		this.endVisit();
		const found = notes === 'item' ? this.selectedItem() : { ...this.parse(), item: null };
		if (!found) return null;
		const visit = openVisit(found.lines, found.model, found.item);
		this.visit = visit;
		return visitText(found.lines, visit);
	}

	/** The visit's own lines as its editor holds them, or null once an outside change took them. */
	visitText(): string | null {
		return this.visit ? visitText(splitLines(this.text), this.visit) : null;
	}

	/**
	 * Whether the visit's notes can take `change`. It changes nothing. Without a visit, a save says so.
	 * Throws when `change` reaches past the lines the visit holds: the editor is out of step with them.
	 */
	notesChangeFits(change: NotesChange): boolean {
		const found = this.visited();
		return !found || fitsInVisit(found.lines, found.model, found.item, found.visit, change);
	}

	/** Saves `change` to the card's notes. All of a visit's saves are one step of the list's undo. */
	saveNotes(change: NotesChange): Typed {
		const typed = this.saveVisit('item', change);
		return 'edit' in typed ? { edit: typed.edit } : typed;
	}

	/** As saveNotes, for the list note. */
	saveListNote(change: NotesChange): TypedListNote {
		return this.saveVisit('listNote', change);
	}

	// Until its first save, a new text's editor holds one empty line; spaces and empty lines alone write nothing.
	private saveNewText(pending: NewText, change: NotesChange): TypedText {
		const place = this.newTextPlace();
		if (!place) return { lost: true };
		const held = [''];
		const paragraph = [...held.slice(0, change.from), ...change.lines, ...held.slice(change.to)];
		if (paragraph.every(isBlank)) return { refused: true, firstRefusal: false };
		return this.refusable(pending, () => {
			const planned = planTextInsert(this.text, this.contentStartOf(this.text), place, paragraph);
			if (!planned) return { lost: true } as const;
			const visit = openTextVisit({ start: planned.line, end: planned.line + paragraph.length });
			this.endNewText();
			this.visit = visit;
			this.history.typed(visit, this.text, planned.next, planned.edit);
			this.follow(planned.next, planned.edit, visit);
			pending.start.line = planned.line;
			return { edit: planned.edit, staysText: this.staysText() };
		});
	}

	// Whether the visit's text as saved still reads as one text, or is empty.
	private staysText(): boolean {
		const range = this.textRange();
		return !range || range.start === range.end || textBlockAt(this.parse().model, range.start)?.end === range.end;
	}

	private newTextPlace(): TextPlace | null {
		const pending = this.newText;
		if (!pending || pending.anchor.line === null) return null;
		return placeOn(pending.place, pending.anchor.line);
	}

	private endVisit(): void {
		this.visit = null;
		this.endNewText();
	}

	private endNewText(): void {
		if (this.newText) this.untrack(this.newText.anchor);
		this.newText = null;
	}

	private saveVisit(notes: NotesVisit['notes'], change: NotesChange): TypedListNote {
		const found = this.visited(notes);
		if (!found) return { lost: true };
		const { lines, model, item, visit } = found;
		return this.refusable(visit, () => {
			const save = saveInVisit(lines, model, item, visit, change);
			visit.piece = save.span;
			return { edit: this.apply(joinLines(save.lines), save.start, save.kind, visit), note: save.note ?? '' };
		});
	}

	private visited(notes?: NotesVisit['notes']) {
		const visit = this.visit;
		if (!visit || (notes && visit.notes !== notes)) return null;
		const found = visit.notes === 'item' ? this.selectedItem() : { ...this.parse(), item: null };
		return found && { ...found, visit };
	}

	private refusable<T extends Typed>(session: { refused: boolean }, save: () => T): T | Exclude<Typed, { edit: OwnEdit }> {
		try {
			return save();
		} catch (error) {
			if (!(error instanceof UnsafeEditError)) throw error;
			const firstRefusal = !session.refused;
			session.refused = true;
			return { refused: true, firstRefusal };
		}
	}
}
