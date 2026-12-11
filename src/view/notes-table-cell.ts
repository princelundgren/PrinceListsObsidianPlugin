import { defaultKeymap, redo, undo } from '@codemirror/commands';
import { Compartment, EditorState, Prec, Transaction } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { htmlToMarkdown, Keymap, Platform } from 'obsidian';
import { pastedData, pasteSource } from '../core/clipboard';
import { formatSelection, type Format } from '../core/format';

export const NOTES_TABLE_CELL_EDITOR_CLASS = 'princelists-table-cell-editor';

export interface CellEditorCallbacks {
	currentText(): string;
	onEdit(nextText: string): boolean;
	onTab(shift: boolean): void;
	onEnter(isPhone: boolean): void;
	onArrow(direction: 'up' | 'down'): void;
	onBackspaceStart(): boolean;
	onEscape(): void;
	onUndo(isRedo: boolean): void;
	onFocusOut(related: HTMLElement | null): void;
}

const readOnlySlot = new Compartment();

/**
 * Owns a single lightweight inner CodeMirror 6 EditorView mounted inside the active table cell.
 * Moves synchronously between cells so mobile WebKit keeps the on-screen keyboard up.
 */
export class CellEditorController {
	view: EditorView | null = null;
	private hostCell: HTMLElement | null = null;
	private isSyncing = false;
	private shiftHeld = false;
	private lastEnterAt = 0;

	constructor(private readonly callbacks: CellEditorCallbacks) {}

	mount(cellEl: HTMLElement, text: string, readOnly: boolean, atEnd: boolean): void {
		this.hostCell = cellEl;
		if (this.view) {
			if (this.view.root !== cellEl.doc) this.view.setRoot(cellEl.doc);
			if (this.view.dom.parentElement !== cellEl) cellEl.appendChild(this.view.dom);
			this.setReadOnly(readOnly);
			this.replaceAll(text, atEnd ? text.length : 0);
			this.view.focus();
			return;
		}
		const pos = atEnd ? text.length : 0;
		this.view = new EditorView({
			parent: cellEl,
			root: cellEl.doc,
			state: EditorState.create({
				doc: text,
				selection: { anchor: pos },
				extensions: [
					readOnlySlot.of(EditorState.readOnly.of(readOnly)),
					EditorView.lineWrapping,
					EditorView.editorAttributes.of({ class: NOTES_TABLE_CELL_EDITOR_CLASS }),
					EditorView.contentAttributes.of({
						spellcheck: 'true',
						autocorrect: 'on',
						autocapitalize: 'on',
						writingsuggestions: 'true',
					}),
					EditorState.transactionFilter.of((tr) => normalizeCellNewlines(tr)),
					Prec.high(
						keymap.of([
							{ key: 'Mod-b', run: () => this.runInlineFormat('bold') },
							{ key: 'Mod-i', run: () => this.runInlineFormat('italic') },
							{ key: 'Mod-k', run: () => this.runInlineFormat('link') },
							{
								key: 'Mod-z',
								run: () => {
									this.callbacks.onUndo(false);
									return true;
								},
							},
							{
								key: 'Mod-Shift-z',
								run: () => {
									this.callbacks.onUndo(true);
									return true;
								},
								preventDefault: true,
							},
							{
								win: 'Ctrl-y',
								linux: 'Ctrl-y',
								run: () => {
									this.callbacks.onUndo(true);
									return true;
								},
							},
						]),
					),
					Prec.high(
						EditorView.domEventHandlers({
							keydown: (evt, editor) => this.onKeyDown(evt, editor),
							keyup: (evt) => {
								this.shiftHeld = evt.shiftKey;
								return false;
							},
							beforeinput: (evt, editor) => this.onBeforeInput(evt, editor),
							paste: (evt, editor) => this.onPaste(evt, editor),
							focusout: (evt) => {
								this.shiftHeld = false;
								const related = evt.relatedTarget as Node | null;
								const el = related?.instanceOf(HTMLElement) ? related : null;
								this.callbacks.onFocusOut(el);
								return false;
							},
						}),
					),
					keymap.of(defaultKeymap.filter((b) => b.key !== 'Enter' && b.key !== 'Mod-Enter' && b.key !== 'Escape')),
				],
			}),
			dispatchTransactions: (trs, editor) => {
				if (this.isSyncing) {
					editor.update(trs);
					return;
				}
				const docChanged = trs.some((tr) => tr.docChanged);
				editor.update(trs);
				if (!docChanged) return;
				const nextText = editor.state.doc.toString();
				if (!this.callbacks.onEdit(nextText)) {
					this.syncFromOuter(this.callbacks.currentText());
				}
			},
		});
		this.view.focus();
	}

	syncFromOuter(outerDisplay: string): void {
		const editor = this.view;
		if (!editor) return;
		const inner = editor.state.doc.toString();
		if (inner.trim() === outerDisplay) return;
		const head = Math.min(editor.state.selection.main.head, outerDisplay.length);
		this.replaceAll(outerDisplay, head);
	}

	setReadOnly(readOnly: boolean): void {
		if (!this.view) return;
		if (this.view.state.readOnly !== readOnly) {
			this.view.dispatch({ effects: readOnlySlot.reconfigure(EditorState.readOnly.of(readOnly)) });
		}
	}

	focus(): void {
		this.view?.focus();
	}

	hasFocus(): boolean {
		return this.view?.hasFocus ?? false;
	}

	selectedText(): string {
		if (!this.view) return '';
		const { from, to } = this.view.state.selection.main;
		return this.view.state.sliceDoc(from, to);
	}

	selection(): { from: number; to: number } {
		if (!this.view) return { from: 0, to: 0 };
		const { from, to } = this.view.state.selection.main;
		return { from, to };
	}

	setSelection(from: number, to: number): void {
		if (!this.view) return;
		const len = this.view.state.doc.length;
		this.view.dispatch({ selection: { anchor: Math.min(from, len), head: Math.min(to, len) } });
	}

	replaceSelection(text: string): void {
		if (!this.view || this.view.state.readOnly) return;
		const clean = text.replace(/\r?\n/g, ' ');
		this.view.dispatch(this.view.state.replaceSelection(clean), { userEvent: clean ? 'input.paste' : 'delete.cut' });
	}

	applyFormat(format: Format): void {
		this.runInlineFormat(format);
	}

	detach(): HTMLElement | null {
		this.shiftHeld = false;
		const cell = this.hostCell;
		this.hostCell = null;
		this.view?.dom.remove();
		return cell;
	}

	destroy(): void {
		this.hostCell = null;
		this.view?.destroy();
		this.view = null;
	}

	private replaceAll(text: string, cursor: number): void {
		const editor = this.view;
		if (!editor) return;
		this.isSyncing = true;
		try {
			editor.dispatch({
				changes: { from: 0, to: editor.state.doc.length, insert: text },
				selection: { anchor: Math.min(cursor, text.length) },
				annotations: Transaction.addToHistory.of(false),
			});
		} finally {
			this.isSyncing = false;
		}
	}

	private runInlineFormat(format: Format): boolean {
		const editor = this.view;
		if (!editor || editor.state.readOnly) return false;
		if (format === 'bulleted' || format === 'numbered' || format === 'checklist' || format === 'codeBlock' || format === 'table') {
			return false;
		}
		const { from, to } = editor.state.selection.main;
		const edit = formatSelection(editor.state.doc.toString(), from, to, format);
		editor.dispatch({
			changes: { from: edit.from, to: edit.to, insert: edit.insert },
			selection: { anchor: edit.selectionStart, head: edit.selectionEnd },
			userEvent: 'input.format',
		});
		return true;
	}

	private onKeyDown(evt: KeyboardEvent, editor: EditorView): boolean {
		this.shiftHeld = evt.shiftKey;
		if (evt.isComposing) return false;
		if (evt.key === 'Escape') {
			evt.preventDefault();
			evt.stopPropagation();
			this.callbacks.onEscape();
			return true;
		}
		if (evt.key === 'Tab') {
			evt.preventDefault();
			evt.stopPropagation();
			this.callbacks.onTab(evt.shiftKey);
			return true;
		}
		if (evt.key === 'Enter' && !Keymap.isModifier(evt, 'Mod')) {
			evt.preventDefault();
			evt.stopPropagation();
			if (this.recentlyHandledEnter()) return true;
			if (evt.shiftKey) {
				this.insertLineBreak(editor);
			} else {
				this.callbacks.onEnter(Platform.isPhone);
			}
			return true;
		}
		if (evt.key === 'ArrowUp' && !evt.shiftKey && !evt.altKey && !Keymap.isModifier(evt, 'Mod')) {
			evt.preventDefault();
			evt.stopPropagation();
			this.callbacks.onArrow('up');
			return true;
		}
		if (evt.key === 'ArrowDown' && !evt.shiftKey && !evt.altKey && !Keymap.isModifier(evt, 'Mod')) {
			evt.preventDefault();
			evt.stopPropagation();
			this.callbacks.onArrow('down');
			return true;
		}
		if (evt.key === 'Backspace') {
			const sel = editor.state.selection.main;
			if (sel.empty && sel.from === 0 && this.callbacks.onBackspaceStart()) {
				evt.preventDefault();
				evt.stopPropagation();
				return true;
			}
		}
		return false;
	}

	private onBeforeInput(evt: InputEvent, editor: EditorView): boolean {
		if (evt.isComposing) return false;
		if (evt.inputType === 'historyUndo' || evt.inputType === 'historyRedo') {
			evt.preventDefault();
			evt.stopPropagation();
			this.callbacks.onUndo(evt.inputType === 'historyRedo');
			return true;
		}
		if (evt.inputType !== 'insertParagraph' && evt.inputType !== 'insertLineBreak') return false;
		evt.preventDefault();
		evt.stopPropagation();
		if (this.recentlyHandledEnter()) return true;
		if (this.shiftHeld) this.insertLineBreak(editor);
		else this.callbacks.onEnter(Platform.isPhone);
		return true;
	}

	private onPaste(evt: ClipboardEvent, editor: EditorView): boolean {
		if (!evt.clipboardData || editor.state.readOnly) return false;
		const data = pastedData(evt.clipboardData);
		if (pasteSource(data, 'markdown') !== 'html') return false;
		evt.preventDefault();
		const md = htmlToMarkdown(data.html).replace(/\r?\n/g, ' ');
		editor.dispatch(editor.state.replaceSelection(md), { userEvent: 'input.paste' });
		return true;
	}

	private insertLineBreak(editor: EditorView): void {
		if (editor.state.readOnly) return;
		editor.dispatch(editor.state.replaceSelection('<br>'), { userEvent: 'input' });
	}

	private recentlyHandledEnter(): boolean {
		const now = Date.now();
		if (now - this.lastEnterAt < 50) return true;
		this.lastEnterAt = now;
		return false;
	}
}

function normalizeCellNewlines(tr: Transaction): Transaction | readonly Transaction[] {
	if (!tr.docChanged) return tr;
	let hasNewline = false;
	tr.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
		if (inserted.lines > 1) hasNewline = true;
	});
	if (!hasNewline) return tr;
	const specs: { from: number; to: number; insert: string }[] = [];
	tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
		specs.push({ from: fromA, to: toA, insert: inserted.toString().replace(/\r?\n/g, ' ') });
	});
	const changes = tr.startState.changes(specs);
	return tr.startState.update({
		changes,
		selection: tr.selection && changes.newLength === tr.newDoc.length ? tr.selection : undefined,
		effects: tr.effects,
		scrollIntoView: tr.scrollIntoView,
		annotations: tr.annotation(Transaction.addToHistory) === false ? Transaction.addToHistory.of(false) : undefined,
		userEvent: tr.annotation(Transaction.userEvent),
	});
}

export function runOuterHistory(outer: EditorView, isRedo: boolean): void {
	if (isRedo) redo(outer);
	else undo(outer);
}
