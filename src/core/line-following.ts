import { mapPieceRange } from './edit-piece';
import { followLine, followRange, ownEdit, type OwnEdit, type RunEdit } from './follow';
import { mapLine } from './guard';
import { EditHistory } from './history';
import { splitLines, type Line } from './lines';
import type { NotesVisit } from './notes-visit';
import { itemAt, parseList, type ItemBlock, type ListModel } from './parse';
import { syncTitleField, type TitleField } from './title-field';

/** A line that follows the view's own edits and outside changes. null once it is gone. */
export interface TrackedLine {
	line: number | null;
}

// The view's text and the state held on its lines: the open card's item (`selected`), the lines the
// view tracks, the title's typing session and the notes' visit. Every edit that moves lines comes
// through here, so the state follows it (spec, "Saving and outside changes"). ListEditing adds the
// sessions that edit it.
export abstract class LineFollowing {
	text = '';
	/** The titleLine of the item whose card is open, or null. */
	selected: number | null = null;
	readonly history = new EditHistory();
	private readonly tracked = new Set<TrackedLine>();
	// `field` changes with every keystroke; the object around it is the typing session.
	protected title: { field: TitleField } | null = null;
	protected visit: NotesVisit | null = null;

	constructor(protected readonly contentStartOf: (text: string) => number) {}

	// For a different file: nothing tracked in the old one may act on the new one.
	reset(): void {
		this.selected = null;
		for (const tracked of this.tracked) tracked.line = null;
		this.tracked.clear();
		this.endCard();
		this.visit = null;
		this.history.clear();
	}

	track(line: number | null): TrackedLine {
		const tracked = { line };
		this.tracked.add(tracked);
		return tracked;
	}

	untrack(tracked: TrackedLine): void {
		this.tracked.delete(tracked);
	}

	closeNotes(): void {
		if (this.visit?.notes === 'item') this.visit = null;
	}

	// One of the view's own one-off writes landed, such as a tick or a removal.
	applyOwn(next: string, edit: OwnEdit): void {
		this.history.wrote(this.text, next, edit);
		this.follow(next, edit);
	}

	// Lines are mapped by text, and a typing session keeps its text (spec, "Saving and outside
	// changes"). A visit whose own lines changed is lost.
	outsideChange(next: string): { lostSelected: boolean } {
		const oldLines = splitLines(this.text);
		const newLines = splitLines(next);
		this.text = next;
		this.history.clear();
		const map = (line: number | null) => (line === null ? null : mapLine(oldLines, newLines, line));
		for (const tracked of this.tracked) tracked.line = map(tracked.line);
		const hadSelected = this.selected !== null;
		this.selected = map(this.selected);
		this.afterMove(newLines);
		const visit = this.visit;
		if (visit) {
			const { range } = visit.piece;
			const mapped = mapPieceRange(oldLines, newLines, range);
			if (!mapped) this.visit = null;
			else visit.piece.range = mapped;
			if (mapped && visit.notes === 'listNote') visit.piece.blankAfter &&= mapLine(oldLines, newLines, range.end) === mapped.end;
		}
		return { lostSelected: hadSelected && this.selected === null };
	}

	protected apply(next: string, start: number, kind: RunEdit['kind'], session: object): OwnEdit {
		const edit = ownEdit(start, this.text, next, kind);
		this.history.typed(session, this.text, next, edit);
		this.follow(next, edit, session);
		return edit;
	}

	// A visit's own saves set its range instead, so `from`, the keystroke's session, skips it.
	protected follow(next: string, edit: OwnEdit, from?: object): void {
		this.text = next;
		for (const tracked of this.tracked) tracked.line = tracked.line === null ? null : followLine(tracked.line, edit);
		const selected = this.selected;
		this.selected = selected === null ? null : followLine(selected, edit);
		this.afterMove(splitLines(next), edit.kind !== 'move' && edit.start === selected ? edit.retitle : undefined);
		const visit = this.visit;
		if (visit && visit !== from) {
			const range = followRange(visit.piece.range, edit);
			if (range) visit.piece.range = range;
			else this.visit = null;
		}
	}

	// A card whose item is gone has no sessions. In one whose line something else changed, the title's
	// saved line follows the change (syncTitleField).
	private afterMove(lines: readonly Line[], retitle?: (line: string) => string): void {
		const line = this.selected === null ? undefined : lines[this.selected];
		if (!line) {
			this.selected = null;
			this.endCard();
		} else if (this.title) {
			this.title.field = syncTitleField(this.title.field, line.text, retitle);
		}
	}

	protected endCard(): void {
		this.title = null;
		this.closeNotes();
	}

	protected parse(): { lines: Line[]; model: ListModel } {
		const lines = splitLines(this.text);
		return { lines, model: parseList(lines, this.contentStartOf(this.text)) };
	}

	protected selectedItem(): { lines: Line[]; model: ListModel; item: ItemBlock } | null {
		if (this.selected === null) return null;
		const { lines, model } = this.parse();
		const item = itemAt(model, this.selected);
		return item ? { lines, model, item } : null;
	}
}
