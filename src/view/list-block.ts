import { debounce, getLinkpath, MarkdownRenderChild, Notice, Platform, type App, type Component, type Menu, type Modal, type TFile } from 'obsidian';
import { guardedWrite, type WriteResult } from '../core/action-write';
import { blockLink } from '../core/block-source';
import { CollapsedHeadings } from '../core/collapsed';
import { planComeBacks } from '../core/come-back';
import { isItemVisible, listInheritedTags, visibleSections, type ItemRow, type SectionRows } from '../core/display';
import { ListEditing } from '../core/editing';
import { NO_LINES_MOVED, type OwnEdit } from '../core/follow';
import { inverse } from '../core/history';
import type { InheritedTags } from '../core/inherited-tags';
import { rememberLast } from '../core/last-result';
import { splitLines, type Line } from '../core/lines';
import type { HeadingPlace, ItemPlace } from '../core/list-actions';
import { missingTyping } from '../core/missing-typing';
import type { OverdueStyle } from '../core/overdue';
import { parseList, type ListModel } from '../core/parse';
import { serialQueue } from '../core/queue';
import type { RepeatDraft } from '../core/repeat-line';
import { RowSelection } from '../core/selection';
import { NO_LIT_TAGS } from '../core/tags';
import type { TextPlace } from '../core/text-actions';
import { dayOf } from '../core/when';
import { WriteEchoes } from '../core/write-echoes';
import type { ArchiveDelay } from '../obsidian/archive-delay';
import { contentStartLine, isListText, listTags } from '../obsidian/marker';
import type { OverdueLook } from '../obsidian/overdue-look';
import { addBlockCardItem, clearOpenBlockCard, closeBlockCardPopovers, registerBlockCardEvents, syncOpenBlockCard } from './block-card';
import { blockDragHost, enableBlockDrag } from './block-drag';
import { drawBlockContent, rowsKey } from './block-draw';
import { registerBlockEvents } from './block-events';
import { noticeLostField, type BlockField } from './block-fields';
import { addBlockHeading, commitBlockHeadingField } from './block-heading';
import { openBlockNewText, undoBlockWrite } from './block-menu';
import { CARD_TITLE_CLASS, dismissCard, type Card } from './card';
import type { CardHost } from './card-host';
import { isInRepeatPopover } from './card-repeat';
import type { TagSheet } from './card-tag-sheet';
import { isInDateSelector, type DatePopover } from './date-selector';
import { showUndoNotice } from './delete';
import type { RowDragHost } from './drag-host';
import type { HeadingField } from './heading-field';
import type { DraftBase } from './line-edit';
import { applyOwnText, outsideChange } from './list-follow';
import { hideViewMenu } from './menu-press';
import { hasNotesFocus } from './notes-table';
import { LIST_BLOCK_CLASS } from './own-rows';
import { showStarColor, showTagColor } from './row-marks';
import { clearSelection } from './select';
import { buildSelectionBar, syncSelectionBar } from './selection-bar';
import { closeSelectionDate } from './selection-date';
import type { SelectionHost } from './selection-host';
import { onTabFocus } from './tab-focus';
import type { TagSuggest } from './tag-suggest';
import { closeTextEditor, dropTextEditor, type TextEditor } from './text-editor';
import { onWindowReturn } from './window-return';
import { CHANGED_ELSEWHERE_NOTICE, SAVE_FAILED_NOTICE, showLostTypingNotice } from './write';

const SAVE_DELAY_MS = 2000;

// A list drawn inside another note by a `princelists` code block (spec, "A list inside another note"
// and "Full item cards in embedded lists"). Top-level blocks open full item cards; nested blocks
// inside another list's notes run in compact mode with an inline title field.
export class ListBlock extends MarkdownRenderChild implements CardHost, SelectionHost {
	readonly editing = new ListEditing(contentStartLine);
	readonly collapsed = new CollapsedHeadings(this.editing);
	readonly selection = new RowSelection(this.editing);
	selecting = false;
	selectionBarEl: HTMLElement | null = null;
	readonly enqueue = serialQueue((error) => console.error(error));
	readonly blocks = new Map<HTMLElement, Component>();
	readonly rowsEl: HTMLElement;
	readonly filter = null;
	readonly useModalPopovers = true;
	compact = false;
	file: TFile | null = null;
	field: BlockField | null = null;
	headingField: HeadingField | null = null;
	textEditor: TextEditor | null = null;
	card: Card | null = null;
	tagField: { el: HTMLElement; input: HTMLInputElement; suggest: TagSuggest } | null = null;
	tagSheet: TagSheet | null = null;
	repeatPopover: { el: HTMLElement; opened: DraftBase; draft: RepeatDraft | 'read-only'; modal: Modal | null } | null = null;
	datePopover: DatePopover | null = null;
	shownMenu: Menu | null = null;
	openModals = 0;
	readonly activeModals = new Set<Modal>();
	swallowNextClick = false;
	dragging = false;
	outsideChanges = 0;
	viewClosed = false;
	showArchived = false;
	readonly requestSave = debounce(() => this.flushSave(), SAVE_DELAY_MS, true);
	private readonly rootEl: HTMLElement;
	private readonly link: string | null;
	private readonly parsedText = rememberLast((text) => {
		const lines = splitLines(text);
		const model = parseList(lines, contentStartLine(text));
		return { lines, model, inherited: listInheritedTags(lines, model, listTags(text)) };
	});
	private echoes = new WriteEchoes();
	private savedText = '';
	private saveChain: Promise<void> = Promise.resolve();
	private shownPath: string | null | undefined;
	private drawnText: string | null = null;
	private drawnRows: string | null = null;
	private rowLookChangedSinceDraw = false;
	private drawnDay: string | null = null;
	private comeBackFailedOn: string | null = null;

	constructor(
		readonly app: App,
		containerEl: HTMLElement,
		source: string,
		private readonly notePath: string,
		readonly archiveDelay: ArchiveDelay,
		readonly overdueLook: OverdueLook,
	) {
		super(containerEl);
		this.link = blockLink(source);
		this.rootEl = containerEl.createDiv({ cls: LIST_BLOCK_CLASS });
		this.rootEl.toggleClass('princelists-is-mobile', Platform.isMobile);
		this.rootEl.toggleClass('princelists-is-phone', Platform.isPhone);
		this.rowsEl = createDiv({ cls: 'princelists-block-rows' });
	}

	get contentEl(): HTMLElement {
		return this.rootEl;
	}

	get text(): string {
		return this.editing.text;
	}

	get selected(): number | null {
		return this.editing.selected;
	}

	get sourcePath(): string {
		return this.file?.path ?? this.notePath;
	}

	get dragsHeadings(): boolean {
		return !this.compact;
	}

	get selectionRowsEl(): HTMLElement {
		return this.rowsEl;
	}

	get selectionFocusEl(): HTMLElement {
		return this.rootEl;
	}

	onSelectionChange(): void {
		syncSelectionBar(this);
	}

	offerGroupUndo(message: string, before: string, after: string, edit: OwnEdit): void {
		const file = this.file;
		const undo = { next: before, expected: after, edit: inverse(edit, after, before) };
		showUndoNotice(message, () => void this.enqueue(() => undoBlockWrite(this, file, undo)));
	}

	addItemAt(place: ItemPlace): void {
		addBlockCardItem(this, place);
	}

	addHeadingAt(place: HeadingPlace): void {
		addBlockHeading(this, place);
	}

	openNewTextAt(place: TextPlace): void {
		openBlockNewText(this, place);
	}

	onload(): void {
		this.compact = this.containerEl.closest('.princelists-content, .princelists-block') !== null;
		this.rootEl.toggleClass('princelists-block-compact', this.compact);
		if (!this.compact) {
			this.rootEl.setAttr('tabindex', '-1');
			this.selectionBarEl = buildSelectionBar(this, this.rootEl);
		}
		const { metadataCache, vault } = this.app;
		this.registerEvent(metadataCache.on('changed', (file, data) => this.fileChanged(file, data)));
		onTabFocus(this, this.app, this.rootEl, () => this.returned());
		onWindowReturn(this, this.rootEl, () => this.returned());
		this.registerEvent(vault.on('create', () => void this.resolve()));
		this.registerEvent(vault.on('rename', () => void this.resolve()));
		this.registerEvent(vault.on('delete', () => void this.resolve()));
		this.registerEvent(this.archiveDelay.onChange(() => this.rowLookChanged()));
		showStarColor(this.rootEl, this.overdueLook.style.starColor);
		showTagColor(this.rootEl, this.overdueLook.style.tagColor);
		this.registerEvent(this.overdueLook.onChange(() => {
			showStarColor(this.rootEl, this.overdueLook.style.starColor);
			showTagColor(this.rootEl, this.overdueLook.style.tagColor);
			this.rowLookChanged();
		}));
		registerBlockEvents(this, this.rootEl, this.notePath);
		if (!this.compact) registerBlockCardEvents(this, this.rootEl);
		enableBlockDrag(this);
		void this.resolve().then(() => this.bringBack());
	}

	onunload(): void {
		this.viewClosed = true;
		this.requestSave.cancel();
		this.flushSave();
		hideViewMenu(this);
		closeSelectionDate(this);
		for (const modal of Array.from(this.activeModals)) modal.close();
		this.activeModals.clear();
		this.selection.clear();
		this.selecting = false;
		if (this.headingField) {
			this.editing.untrack(this.headingField.heading);
			this.headingField = null;
		}
		dropTextEditor(this);
		clearOpenBlockCard(this);
		closeBlockCardPopovers(this);
		dismissCard(this);
		this.clearBlocks();
	}

	lines(): readonly Line[] {
		return this.parse().lines;
	}

	parse(): { lines: readonly Line[]; model: Readonly<ListModel>; inherited: InheritedTags } {
		return this.parsedText(this.editing.text);
	}

	render(): void {
		this.draw();
	}

	dropBlock(el: HTMLElement): void {
		const block = this.blocks.get(el);
		if (block) this.removeChild(block);
		this.blocks.delete(el);
	}

	clearBlocks(): void {
		for (const block of this.blocks.values()) this.removeChild(block);
		this.blocks.clear();
	}

	rereadText(text: string): void {
		this.takeOutsideChange(text);
	}

	onOwnWrite(text: string): void {
		this.echoes.wrote(text);
		this.savedText = text;
	}

	onCardChange(): void {
		if (!this.compact) {
			if (this.card) {
				commitBlockHeadingField(this);
				closeTextEditor(this, null);
			}
			syncOpenBlockCard(this);
		}
	}

	onCardClose(): void {
		if (!this.compact) this.flushSave();
	}

	onRowPutBack(): void {
		this.drawnText = this.editing.text;
		this.drawnRows = this.file && this.message() === null ? rowsKey(this.file, this.overdueStyle(), this.shownSections()) : null;
	}

	isRowVisible(row: ItemRow): boolean {
		const { lines, model, inherited } = this.parse();
		return isItemVisible(
			lines,
			model,
			new Date(),
			{
				showArchived: false,
				starredOnly: false,
				lit: NO_LIT_TAGS,
				archiveDelayMs: this.archiveDelay.ms,
				find: null,
				keepLine: null,
				collapsed: this.compact ? new Set() : this.collapsed.lines(),
			},
			row.titleLine,
			inherited,
		);
	}

	popoverBounds(): { top: number; right: number; bottom: number; left: number } {
		const win = this.containerEl.win;
		return { top: 0, left: 0, right: win.innerWidth, bottom: win.innerHeight };
	}

	flushSave(): void {
		void this.save().catch((error: unknown) => {
			console.error(error);
			new Notice(SAVE_FAILED_NOTICE);
		});
	}

	// Serializes pending saves so overlapping debounce/close/action flushes never race on savedText.
	save(): Promise<void> {
		this.requestSave.cancel();
		const run = this.saveChain.then(() => this.saveOnce());
		this.saveChain = run.catch(() => {});
		return run;
	}

	private async saveOnce(): Promise<void> {
		const file = this.file;
		const next = this.editing.text;
		const expected = this.savedText;
		if (!file || next === expected) return;
		let mismatch = false;
		let wrote = false;
		try {
			await this.app.vault.process(file, (disk) => {
				if (this.file !== file) return disk;
				if (disk !== expected && disk !== next) {
					mismatch = true;
					return disk;
				}
				wrote = true;
				this.echoes.wrote(next);
				this.savedText = next;
				return next;
			});
		} catch (error) {
			if (wrote && this.savedText === next) this.savedText = expected;
			throw error;
		}
		if (mismatch) {
			if (!this.viewClosed && this.file === file) {
				const disk = await this.app.vault.read(file);
				if (!this.viewClosed && this.file === file) {
					this.takeOutsideChange(disk);
					return;
				}
			}
			new Notice(CHANGED_ELSEWHERE_NOTICE);
		}
	}

	async write(next: string, expected: string, edit: OwnEdit, refusedNotice: string | null = CHANGED_ELSEWHERE_NOTICE): Promise<WriteResult> {
		const { file, editing } = this;
		if (!file || this.viewClosed) return 'refused';
		const outcome = await guardedWrite(
			{
				get text() {
					return editing.text;
				},
				save: () => this.save(),
				process: (fn) => this.app.vault.process(file, fn),
				sameFile: () => !this.viewClosed && this.file === file,
				took: (text) => {
					this.echoes.wrote(text);
					this.savedText = text;
					applyOwnText(this, text, edit);
				},
				reread: async () => {
					const text = await this.app.vault.read(file);
					if (!this.viewClosed && this.file === file) this.takeOutsideChange(text);
				},
			},
			next,
			expected,
		).catch((error: unknown) => {
			console.error(error);
			new Notice(SAVE_FAILED_NOTICE);
			return 'failed' as const;
		});
		if (outcome === 'failed') return outcome;
		if (outcome !== 'written' && refusedNotice !== null) new Notice(refusedNotice);
		return outcome === 'written' ? outcome : 'refused';
	}

	bringBack(): void {
		const { file } = this;
		if (!file || this.viewClosed || !this.rootEl.isShown() || this.field || this.headingField || this.card || this.textEditor || this.dragging || this.message() !== null) return;
		void this.enqueue(async () => {
			if (this.viewClosed || this.file !== file || this.field || this.headingField || this.card || this.textEditor || this.dragging || this.message() !== null) return;
			const text = this.editing.text;
			if (text === this.comeBackFailedOn) return;
			const planned = planComeBacks(text, contentStartLine(text), new Date());
			if (!planned) return;
			const result = await this.write(planned.next, text, NO_LINES_MOVED, null);
			if (result === 'failed') this.comeBackFailedOn = text;
			if (result === 'written' && !this.field) this.draw();
		});
	}

	private returned(): void {
		if (this.drawnDay !== null && dayOf(new Date()) !== this.drawnDay) this.rowLookChanged();
		this.bringBack();
	}

	dragHost(): RowDragHost {
		return blockDragHost(this);
	}

	rowsMatchText(): boolean {
		return this.compact ? this.editing.text === this.drawnText : this.drawnRows !== null;
	}

	drawIfChanged(): void {
		if (!this.dragging && (this.editing.text !== this.drawnText || this.rowLookChangedSinceDraw)) this.draw();
	}

	draw(): void {
		this.drawWith(null);
	}

	private drawWith(sections: SectionRows[] | null): void {
		if (this.viewClosed) return;
		this.drawnText = this.editing.text;
		this.rowLookChangedSinceDraw = false;
		this.drawnDay = dayOf(new Date());
		this.drawnRows = null;
		this.dragging = false;
		const { file } = this;
		const message = this.message();
		const shown = file && message === null ? (sections ?? this.shownSections()) : [];
		if (file && message === null) this.drawnRows = rowsKey(file, this.overdueStyle(), shown);
		drawBlockContent(this, this.rootEl, file, message, shown);
	}

	private shownSections(): SectionRows[] {
		const { lines, model, inherited } = this.parse();
		return visibleSections(
			lines,
			model,
			new Date(),
			{ showArchived: false, starredOnly: false, lit: NO_LIT_TAGS, archiveDelayMs: this.archiveDelay.ms, find: null, keepLine: this.selected, collapsed: this.compact ? new Set() : this.collapsed.lines() },
			inherited,
		);
	}

	overdueStyle(): OverdueStyle {
		return this.overdueLook.style;
	}

	private rowLookChanged(): void {
		if (this.field || this.dragging) this.rowLookChangedSinceDraw = true;
		else this.drawIfRowsChanged();
	}

	private drawIfRowsChanged(): void {
		const { file, drawnRows } = this;
		if (!file || drawnRows === null || this.message() !== null) {
			this.draw();
			return;
		}
		const sections = this.shownSections();
		if (rowsKey(file, this.overdueStyle(), sections) === drawnRows) this.drawnText = this.editing.text;
		else this.drawWith(sections);
	}

	private message(): string | null {
		if (this.link === null) return 'This block needs a link to a list, such as [[Groceries]].';
		if (!this.file) return `[[${this.link}]] doesn't lead to a note.`;
		if (this.file.path === this.notePath) return `[[${this.link}]] is this note, so it can't show here.`;
		return isListText(this.editing.text) ? null : `[[${this.link}]] isn't a list.`;
	}

	private async resolve(): Promise<void> {
		const file = this.link === null ? null : this.app.metadataCache.getFirstLinkpathDest(getLinkpath(this.link), this.notePath);
		if (file === this.file) {
			if ((file?.path ?? null) === this.shownPath) return;
			this.shownPath = file?.path ?? null;
			if (this.field || this.dragging) this.rowLookChangedSinceDraw = true;
			else this.draw();
			return;
		}
		this.requestSave.cancel();
		if (this.file) await this.save().catch((error: unknown) => console.error(error));
		if (this.viewClosed) return;
		const latest = this.link === null ? null : this.app.metadataCache.getFirstLinkpathDest(getLinkpath(this.link), this.notePath);
		if (latest !== file || file === this.file) return;
		this.file = file;
		this.shownPath = file?.path ?? null;
		this.drawnRows = null;
		if (this.field) noticeLostField(this.field);
		this.field = null;
		hideViewMenu(this);
		closeSelectionDate(this);
		for (const modal of Array.from(this.activeModals)) modal.close();
		this.activeModals.clear();
		if (!this.compact) clearSelection(this);
		if (this.headingField) {
			this.editing.untrack(this.headingField.heading);
			this.headingField = null;
		}
		dropTextEditor(this);
		this.collapsed.clear();
		if (this.card) dismissCard(this);
		clearOpenBlockCard(this);
		this.echoes = new WriteEchoes();
		this.savedText = '';
		this.comeBackFailedOn = null;
		this.editing.reset();
		this.outsideChanges++;
		const text = file && file.extension === 'md' && file.path !== this.notePath ? await this.app.vault.cachedRead(file) : '';
		if (this.viewClosed || this.file !== file) return;
		this.savedText = text;
		this.editing.text = text;
		this.draw();
	}

	private fileChanged(file: TFile, data: string): void {
		if (file !== this.file || file.path === this.notePath) return;
		if (this.echoes.isEcho(data) || data === this.editing.text) return;
		this.takeOutsideChange(data);
	}

	private focusedUnsavedText(): { text: string; field: 'title' | 'notes' } | null {
		if (this.card) {
			const title = this.card.el.querySelector<HTMLTextAreaElement>(`.${CARD_TITLE_CLASS}`);
			if (title && this.contentEl.doc.activeElement === title) return { text: title.value, field: 'title' };
			if (hasNotesFocus(this.card.editor) && this.card.editor) return { text: this.card.editor.state.doc.toString(), field: 'notes' };
		}
		if (hasNotesFocus(this.textEditor?.editor) && this.textEditor) return { text: this.textEditor.editor.state.doc.toString(), field: 'notes' };
		return null;
	}

	private takeOutsideChange(text: string): void {
		const hadUnsaved = !this.compact && this.editing.text !== this.savedText;
		const typed = hadUnsaved ? this.focusedUnsavedText() : null;
		this.requestSave.cancel();
		this.savedText = text;
		if (this.compact) {
			this.outsideChanges++;
			this.editing.outsideChange(text);
			if (!this.field) this.drawIfRowsChanged();
			return;
		}
		const hadCard = this.card !== null;
		const activeBefore = this.contentEl.doc.activeElement;
		const inPopoverBefore =
			hadCard &&
			activeBefore?.instanceOf(HTMLElement) === true &&
			(isInRepeatPopover(this, activeBefore) || isInDateSelector(this, activeBefore));
		outsideChange(this, text);
		const cardNotified = this.card?.lostAt != null || (hadCard && this.card === null && inPopoverBefore);
		if (hadUnsaved && !cardNotified) {
			if (typed && missingTyping(text, typed.text, typed.field)) showLostTypingNotice(this.contentEl.win, typed.text);
			else new Notice(CHANGED_ELSEWHERE_NOTICE);
			const active = this.contentEl.doc.activeElement;
			if (active?.instanceOf(HTMLElement) && (this.card?.el.contains(active) || this.textEditor?.el.contains(active))) {
				active.blur();
			}
		}
		if (this.card || this.textEditor) this.draw();
		else this.drawIfRowsChanged();
	}
}
