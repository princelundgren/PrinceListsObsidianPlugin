import type { EditorView } from '@codemirror/view';
import type { App, Component, Menu, Modal, TFile } from 'obsidian';
import type { CollapsedHeadings } from '../core/collapsed';
import type { ItemRow } from '../core/display';
import type { ListEditing } from '../core/editing';
import type { InheritedTags } from '../core/inherited-tags';
import type { Line } from '../core/lines';
import type { ListModel } from '../core/parse';
import type { RepeatDraft } from '../core/repeat-line';
import type { ListSort } from '../core/sort';
import type { ArchiveDelay } from '../obsidian/archive-delay';
import type { OverdueLook } from '../obsidian/overdue-look';
import type { Card } from './card';
import type { TagSheet } from './card-tag-sheet';
import type { DatePopover } from './date-selector';
import type { FindPaint } from './find-highlight';
import type { DraftBase } from './line-edit';
import type { NotesSource } from './notes-source';
import type { RowHost } from './render-list';
import type { TagSuggest } from './tag-suggest';
import type { TextEditor } from './text-editor';

/** Whether `target` is inside the open card or its gallery modal overlay. */
export function isInCardOverlay(card: { el: HTMLElement; overlay?: HTMLElement | null } | null, target: Node | null): boolean {
	if (!card || !target) return false;
	return card.el.contains(target) || Boolean(card.overlay?.contains(target));
}

/**
 * A view or embedded list block that can host an open item card, its notes editor, popovers,
 * tag sheet, and item quick actions. Both `PrinceListView` and `ListBlock` implement this.
 */
export interface CardHost extends Component, RowHost {
	readonly app: App;
	readonly containerEl: HTMLElement;
	readonly contentEl: HTMLElement;
	readonly editing: ListEditing;
	readonly collapsed: CollapsedHeadings;
	readonly archiveDelay: ArchiveDelay;
	readonly overdueLook: OverdueLook;
	readonly blocks: Map<HTMLElement, Component>;
	readonly enqueue: (task: () => Promise<void>) => Promise<void>;
	readonly text: string;
	readonly selected: number | null;
	readonly sourcePath: string;
	readonly filter: string | null;
	readonly useModalPopovers?: boolean;
	readonly findPaint?: FindPaint;
	readonly listNoteEditor?: EditorView | null;
	textEditor: TextEditor | null;
	readonly onFileWritten?: (path: string) => void;
	file: TFile | null;
	card: Card | null;
	tagField: { el: HTMLElement; input: HTMLInputElement; suggest: TagSuggest } | null;
	tagSheet: TagSheet | null;
	repeatPopover: { el: HTMLElement; opened: DraftBase; draft: RepeatDraft | 'read-only'; modal: Modal | null } | null;
	datePopover: DatePopover | null;
	shownMenu: Menu | null;
	openModals?: number;
	readonly activeModals?: Set<Modal>;
	swallowNextClick: boolean;
	outsideChanges: number;
	viewClosed: boolean;
	showArchived: boolean;
	readonly sortBy?: ListSort;
	lines(): readonly Line[];
	parse(): { lines: readonly Line[]; model: Readonly<ListModel>; inherited: InheritedTags };
	render(focusing?: Element | null): void;
	requestSave(): void;
	save(): Promise<void>;
	dropBlock(el: HTMLElement): void;
	rereadText(text: string): void;
	isRowVisible(row: ItemRow): boolean;
	isGallery?(): boolean;
	popoverBounds?(): { top: number; right: number; bottom: number; left: number };
	onCardChange?(): void;
	onCardClose?(): void;
	onRowPutBack?(): void;
	onOwnWrite?(text: string): void;
	listNoteSource?(): NotesSource;
	handleUndoKey?(evt: KeyboardEvent): boolean;
	handleRedoKey?(evt: KeyboardEvent): boolean;
}
