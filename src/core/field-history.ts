import { HISTORY_LIMIT } from './history';

/** A text field's text and selection. */
export interface FieldState {
	value: string;
	start: number;
	end: number;
}

// The kinds of change that join the step before them while they go on where it stopped, as typing
// does in a note.
const RUNS = new Set(['insertText', 'composition', 'deleteContentBackward', 'deleteContentForward']);
// Composition input types reported across engines (including WebKit's delete + insertFrom sequence).
const COMPOSITION = new Set(['insertCompositionText', 'deleteCompositionText', 'deleteByComposition', 'insertFromComposition']);

// One field's own undo and redo. A field changed by a script loses the browser's undo, so a card's
// fields keep theirs here. `kind` is the input event's inputType, or 'script' for a change the view
// made.
export class FieldHistory {
	private readonly undoSteps: FieldState[] = [];
	private readonly redoSteps: FieldState[] = [];
	private last: { kind: string; after: FieldState } | null = null;
	private pending: { before: FieldState; kind: string } | null = null;

	/** A change is about to happen, as beforeinput says; `didChange` gives the state after it. */
	willChange(before: FieldState, kind: string): void {
		this.pending = { before, kind };
	}

	didChange(after: FieldState): void {
		const pending = this.pending;
		this.pending = null;
		if (pending) this.changed(pending.before, after, pending.kind);
	}

	changed(before: FieldState, after: FieldState, kind: string): void {
		this.pending = null;
		const isComposition = COMPOSITION.has(kind);
		const runKind = isComposition ? 'composition' : kind;
		const joins = this.last !== null && this.last.kind === runKind && RUNS.has(runKind) && sameState(this.last.after, before);
		if (before.value === after.value) {
			if (joins && isComposition) {
				this.continueComposition(after, kind);
			} else if (kind === 'insertFromComposition') {
				this.last = null;
			}
			return;
		}
		this.redoSteps.length = 0;
		if (!joins) {
			this.undoSteps.push(before);
			if (this.undoSteps.length > HISTORY_LIMIT) this.undoSteps.shift();
		} else if (isComposition) {
			this.continueComposition(after, kind);
			return;
		}
		this.last = kind === 'insertFromComposition' ? null : { kind: runKind, after };
	}

	private continueComposition(after: FieldState, kind: string): void {
		const top = this.undoSteps[this.undoSteps.length - 1];
		const returned = top !== undefined && (kind === 'insertFromComposition' ? top.value === after.value : sameState(top, after));
		if (returned) {
			this.undoSteps.pop();
			this.last = null;
			return;
		}
		this.last = kind === 'insertFromComposition' ? null : { kind: 'composition', after };
	}

	/** The state to restore, or null when there is nothing to undo. */
	undo(current: FieldState): FieldState | null {
		return this.step(this.undoSteps, this.redoSteps, current);
	}

	redo(current: FieldState): FieldState | null {
		return this.step(this.redoSteps, this.undoSteps, current);
	}

	private step(from: FieldState[], to: FieldState[], current: FieldState): FieldState | null {
		// A change announced but never made, such as a Backspace at the start, mustn't pair with this step.
		this.pending = null;
		const state = from.pop();
		if (!state) return null;
		to.push(current);
		this.last = null;
		return state;
	}
}

function sameState(a: FieldState, b: FieldState): boolean {
	return a.value === b.value && a.start === b.start && a.end === b.end;
}
