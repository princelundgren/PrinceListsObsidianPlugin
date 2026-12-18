import { debounce, FileView, getLanguage, type Menu, Platform, Scope, setIcon, setTooltip, type Component, type TFile, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { SCHEDULE_ICON, VIEW_TYPE_MARKDOWN, VIEW_TYPE_SCHEDULE } from '../constants';
import { labelWithKey } from '../core/key-name';
import { serialQueue } from '../core/queue';
import { isFiltered, type Find } from '../core/display';
import type { OverdueStyle } from '../core/overdue';
import { byList, filterScheduleItems, scheduleFindsNothing, scheduleStripTags, shownScheduleGroups, unarchived, type ScheduledItem, type ScheduleGroup } from '../core/schedule';
import { calendarDayMarkers, dayFindsNothing, fullDayLabel, itemsForDay } from '../core/schedule-calendar';
import type { SharedScheduleInput } from '../core/share';
import type { TagStripMode } from '../core/tag-strip-mode';
import { litForStrip, NO_LIT_TAGS, type LitTags } from '../core/tags';
import { dayOf } from '../core/when';
import type { ArchiveDelay } from '../obsidian/archive-delay';
import { isScheduleText } from '../obsidian/marker';
import type { OverdueLook } from '../obsidian/overdue-look';
import { openAsMarkdown } from '../obsidian/switch';
import { addCollapseArrow } from './collapse';
import { bringBackInSchedule } from './come-back';
import { targetOf } from './dom';
import { addStarredOnlyItem, addStarredToggle, buildFilterField, FILTER_ICON, FILTER_TOGGLE_SELECTOR, FILTER_PAUSE_MS, FIND_BUTTON_CLASS, findOf, NO_MATCH_CLASS, NO_MATCH_HINT, openFilter, registerFilterEvents, removeFilterField, syncFilterButton, syncStarredToggle, toggleStarredOnly, type FilterField, type FilterHost } from './filter';
import { FindPaint } from './find-highlight';
import { FIND_KEY_NAME } from './keys';
import type { MonthGrid } from './month-grid';
import type { MarkdownHost } from './notes';
import { HEADING_CLASS, ITEM_TITLE_CLASS, ITEMS_CLASS, OPEN_AS_MARKDOWN_CLASS } from './render-list';
import { showStarColor, showTagColor } from './row-marks';
import { clearSelectedDayOnEscape, drawSelectedDay, handleScheduleCalendarKeyDown, syncScheduleCalendar } from './schedule-calendar';
import { GROUP_BUTTON_CLASS, onScheduleClick, SHARE_BUTTON_CLASS } from './schedule-click';
import { isList, listChanged, listDeleted, listRenamed, readList, type ReadList } from './schedule-lists';
import { buildListHeading, buildScheduleRow, LIST_NAME_CLASS, ROW_LIST_CLASS } from './schedule-row';
import { SHARE_ICON, shareSchedule } from './share-actions';
import { buildTagStrip, clampTagStripInView, showsTagStrip } from './tag-strip';
import { onWindowReturn } from './window-return';

const GROUP_NAMES: Record<ScheduleGroup, string> = {
	overdue: 'Overdue',
	today: 'Today',
	upcoming: 'Upcoming',
};

const EMPTY_GROUP_HINTS: Partial<Record<ScheduleGroup, string>> = {
	today: 'No items today.',
	upcoming: 'No upcoming items.',
};

// What Find colors in the Schedule: titles, and list names, which it searches too.
const FIND_SELECTOR = `.${ITEM_TITLE_CLASS}, .${ROW_LIST_CLASS}, .${LIST_NAME_CLASS}`;

/** Whether the Schedule groups by list, which the plugin keeps for every Schedule. */
export interface ScheduleLayout {
	byList(): boolean;
	setByList(on: boolean): void;
}

// Every list's items with a When, by day (spec, "When and the Schedule view").
// Extends FileView with allowNoFile so both the sidebar Schedule (no file) and Schedule notes share one view.
export class ScheduleView extends FileView implements MarkdownHost, FilterHost {
	override allowNoFile = true;
	// Static in the sidebar (no file) so links open in the main area; navigable when backed by a Schedule note.
	override navigation = false;
	/** True when a file loaded into this view no longer carries `princelists: schedule`. */
	notASchedule = false;
	private closed = false;
	private awaitingState = false;
	private settingStates = 0;
	private loadingFiles = 0;
	private fileLoads = 0;
	lists = new Map<string, ReadList>();
	readonly rows = new WeakMap<Element, ScheduledItem>();
	readonly headings = new WeakMap<Element, ScheduleGroup>();
	readonly listHeadings = new WeakMap<Element, string>();
	// Only while the view is open, as a list's collapsed headings.
	readonly collapsed = new Set<ScheduleGroup>();
	// Ticks run in turn, so each is worked out on the text the one before it wrote.
	readonly enqueue = serialQueue((error) => console.error(error));
	// Paths an event updated while a refresh was reading, which its older reads must not overwrite.
	// null while no refresh is reading.
	updatedPaths: Set<string> | null = null;
	private refreshes = 0;
	// Each list's text its last comeback failed to write on: a failed write isn't tried again (step one's
	// design, "Saving").
	readonly comeBackFailedOn = new Map<string, string>();
	private blocks: Component[] = [];
	// The colors of what Cmd+F's words match in the titles and list names.
	private readonly findPaint = new FindPaint();
	// Today, the overdue settings, the groups and the tag strip as drawn last. Every field but the notes counts: the rows keep these items, and ticks use their lines.
	private drawn: string | null = null;
	// Today, the selected day and the calendar markers as drawn last, so no-op draws skip rewriting the grid.
	private drawnCalendar: string | null = null;
	// The day drawn last, whose days read differently after midnight.
	private drawnDay: string | null = null;
	filter: string | null = null;
	filterField: FilterField | null = null;
	/** Off each time the Schedule opens, as its filter is. */
	starredOnly = false;
	/** What the tag strip has lit. */
	litTags: LitTags = NO_LIT_TAGS;
	tagStripExpanded = false;
	/** The calendar day currently filtering the list, or null for Overdue, Today and Upcoming. */
	selectedDay: string | null = null;
	calendarGrid: MonthGrid | null = null;
	readonly redrawFiltered = debounce(() => {
		if (!this.isScheduleSuspended()) this.render();
	}, FILTER_PAUSE_MS, true);
	// Its own scrolling element, as a list's, so the page takes the list's margins.
	private readonly scrollEl = this.contentEl.createDiv({ cls: 'princelists-scroll' });
	// Not `titleEl`: ItemView uses `titleEl` internally for the pane header title.
	private readonly headingEl: HTMLElement;
	private readonly groupButton: HTMLElement;
	private readonly findButton: HTMLElement;
	private readonly shareButton: HTMLElement;
	private readonly filterSlotEl: HTMLElement;
	private readonly calendarSlotEl: HTMLElement;
	// Drawn again on each change, apart from the title, the find field and the calendar, which keep focus.
	private readonly groupsEl: HTMLElement;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly archiveDelay: ArchiveDelay,
		private readonly overdueLook: OverdueLook,
		readonly tagStripMode: () => TagStripMode,
		readonly layout: ScheduleLayout,
	) {
		super(leaf);
		const sizer = this.scrollEl.createDiv({ cls: 'princelists-sizer' });
		const titleRow = sizer.createDiv({ cls: 'princelists-schedule-title-row' });
		this.headingEl = titleRow.createDiv({ cls: 'princelists-schedule-title', text: 'Schedule', attr: { role: 'heading', 'aria-level': 1 } });
		// Here rather than in the view's header, which a sidebar hides.
		this.groupButton = titleRow.createEl('button', { cls: GROUP_BUTTON_CLASS });
		setIcon(this.groupButton, 'calendar-arrow-down');
		setTooltip(this.groupButton, 'Sort by date');
		this.syncGroupButton();
		this.findButton = titleRow.createEl('button', { cls: FIND_BUTTON_CLASS });
		setIcon(this.findButton, FILTER_ICON);
		setTooltip(this.findButton, labelWithKey('Filter schedule', FIND_KEY_NAME));
		syncFilterButton(this.findButton, this);
		this.shareButton = titleRow.createEl('button', { cls: SHARE_BUTTON_CLASS });
		setIcon(this.shareButton, SHARE_ICON);
		setTooltip(this.shareButton, 'Share schedule');
		this.filterSlotEl = sizer.createDiv();
		this.calendarSlotEl = sizer.createDiv();
		this.groupsEl = sizer.createDiv();
		// Only while the Schedule has focus, as in a list: elsewhere Cmd+F stays Obsidian's search.
		this.scope = new Scope(this.app.scope);
		this.scope.register(['Mod'], 'f', () => {
			if (this.isScheduleSuspended()) return;
			openFilter(this);
			return false;
		});
		this.scope.register([], 'Escape', (evt) => clearSelectedDayOnEscape(this, evt));
	}

	getViewType(): string {
		return VIEW_TYPE_SCHEDULE;
	}

	getDisplayText(): string {
		return this.file ? this.file.basename : 'Schedule';
	}

	getIcon(): string {
		return SCHEDULE_ICON;
	}

	private async resumeSchedule(): Promise<void> {
		if (this.isScheduleSuspended()) return;
		await this.refresh();
		if (!this.isScheduleSuspended()) this.render();
	}

	override async setState(state: unknown, result: ViewStateResult): Promise<void> {
		let failed = false;
		this.settingStates++;
		try {
			await super.setState(state, result);
		} catch (error) {
			failed = true;
			throw error;
		} finally {
			this.settingStates--;
			this.awaitingState = false;
			if (failed && !this.isScheduleSuspended()) void this.resumeSchedule();
		}
		if (this.file) result.history = false;
		// Refresh here rather than in onOpen, which runs before setState loads a file and can mark notASchedule.
		await this.resumeSchedule();
	}

	override async onLoadFile(file: TFile): Promise<void> {
		const load = ++this.fileLoads;
		let failed = false;
		this.loadingFiles++;
		try {
			await super.onLoadFile(file);
			if (load === this.fileLoads && !this.closed && this.file === file) {
				this.navigation = true;
				this.headingEl.textContent = file.basename;
				let text: string;
				try {
					text = await this.app.vault.cachedRead(file);
				} catch (error) {
					if (load === this.fileLoads && !this.closed && this.file === file) {
						this.notASchedule = true;
						this.awaitingState = false;
						this.clearLists();
						this.render();
					}
					throw error;
				}
				if (load === this.fileLoads && !this.closed && this.file === file) {
					this.notASchedule = !isScheduleText(text);
					this.awaitingState = false;
					if (this.notASchedule) this.clearLists();
					this.drawn = null;
					this.drawnCalendar = null;
					if (this.notASchedule) this.render();
				}
			}
		} catch (error) {
			failed = true;
			throw error;
		} finally {
			this.loadingFiles--;
			if (failed && !this.isScheduleSuspended()) void this.resumeSchedule();
		}
		await this.resumeSchedule();
	}

	override async onUnloadFile(file: TFile): Promise<void> {
		const unload = ++this.fileLoads;
		await super.onUnloadFile(file);
		if (unload !== this.fileLoads || this.closed) return;
		const wasNotASchedule = this.notASchedule;
		this.navigation = false;
		this.notASchedule = false;
		this.headingEl.textContent = 'Schedule';
		if (wasNotASchedule) this.groupsEl.empty();
		if (wasNotASchedule && !this.isScheduleSuspended()) {
			this.drawn = null;
			this.drawnCalendar = null;
			this.render();
			void this.refresh();
		}
	}

	override async onRename(file: TFile): Promise<void> {
		await super.onRename(file);
		this.headingEl.textContent = file.basename;
	}

	async onOpen(): Promise<void> {
		await super.onOpen();
		this.closed = false;
		this.awaitingState = true;
		this.contentEl.addClass('princelists-content', 'princelists-schedule');
		this.containerEl.toggleClass('princelists-clears-status-bar', !Platform.isMobile);
		this.contentEl.toggleClass('princelists-is-mobile', Platform.isMobile);
		this.contentEl.toggleClass('princelists-is-phone', Platform.isPhone);
		const { workspace, metadataCache, vault } = this.app;
		this.registerEvent(workspace.on('active-leaf-change', (leaf) => {
			if (leaf === this.leaf) void this.refresh();
		}));
		onWindowReturn(this, this.containerEl, () => {
			if (this.isScheduleSuspended()) return;
			// No timer moves the rows' days, so on a new day the window's focus draws them again.
			if (this.drawnDay !== null && dayOf(new Date()) !== this.drawnDay) this.draw();
			bringBackInSchedule(this);
		});
		this.registerEvent(
			metadataCache.on('changed', (file, data, cache) => {
				if (this.file && file === this.file && !this.isUnavailable()) {
					if (!isScheduleText(data)) {
						if (!this.notASchedule) void this.leaf.setViewState({ type: VIEW_TYPE_MARKDOWN, state: { file: file.path } });
					} else if (this.notASchedule) {
						this.notASchedule = false;
						this.drawn = null;
						this.drawnCalendar = null;
						this.render();
						void this.refresh();
					}
				}
				listChanged(this, file, data, cache);
			}),
		);
		this.registerEvent(vault.on('rename', (file, oldPath) => void listRenamed(this, file, oldPath)));
		this.registerEvent(vault.on('delete', (file) => listDeleted(this, file.path)));
		this.registerEvent(this.archiveDelay.onChange(() => {
			if (!this.isScheduleSuspended()) this.draw();
		}));
		showStarColor(this.contentEl, this.overdueLook.style.starColor);
		showTagColor(this.contentEl, this.overdueLook.style.tagColor);
		this.registerEvent(this.overdueLook.onChange(() => {
			showStarColor(this.contentEl, this.overdueLook.style.starColor);
			showTagColor(this.contentEl, this.overdueLook.style.tagColor);
			if (!this.isScheduleSuspended()) this.draw();
		}));
		this.registerDomEvent(this.contentEl, 'click', (evt) => onScheduleClick(this, evt));
		this.registerDomEvent(this.contentEl, 'keydown', (evt) => handleScheduleCalendarKeyDown(this, evt));
		this.registerDomEvent(this.contentEl, 'mousedown', (evt) => {
			if (targetOf(evt)?.closest(FILTER_TOGGLE_SELECTOR)) evt.preventDefault();
		});
		registerFilterEvents(this, this.contentEl);
	}

	async onClose(): Promise<void> {
		this.closed = true;
		this.fileLoads++;
		this.awaitingState = false;
		this.clearLists();
		this.drawn = null;
		this.drawnCalendar = null;
		this.drawnDay = null;
		this.redrawFiltered.cancel();
		this.filter = null;
		this.starredOnly = false;
		this.litTags = NO_LIT_TAGS;
		this.tagStripExpanded = false;
		this.selectedDay = null;
		this.calendarGrid = null;
		this.calendarSlotEl.empty();
		removeFilterField(this);
		this.collapsed.clear();
		this.removeBlocks();
		this.findPaint.clear();
		await super.onClose();
	}

	async refresh(): Promise<void> {
		if (this.isScheduleSuspended()) return;
		const refresh = ++this.refreshes;
		const updatedPaths = new Set<string>();
		this.updatedPaths = updatedPaths;
		const { vault, metadataCache } = this.app;
		const files = vault.getMarkdownFiles().filter((file) => isList(metadataCache.getFileCache(file)));
		// The events keep a held list current.
		const read = await Promise.all(
			files.map(async (file) => [file.path, this.lists.get(file.path) ?? readList(file, await vault.cachedRead(file))] as const),
		);
		if (refresh !== this.refreshes || this.isScheduleSuspended()) {
			if (this.updatedPaths === updatedPaths) this.updatedPaths = null;
			return;
		}
		this.updatedPaths = null;
		const lists = new Map(read.filter(([path]) => !updatedPaths.has(path)));
		for (const path of updatedPaths) {
			const list = this.lists.get(path);
			if (list) lists.set(path, list);
		}
		this.lists = lists;
		this.draw();
		bringBackInSchedule(this);
	}

	onResize(): void {
		super.onResize();
		clampTagStripInView(this);
	}

	onPaneMenu(menu: Menu, source: string): void {
		super.onPaneMenu(menu, source);
		if (!this.isScheduleSuspended()) {
			addStarredOnlyItem(menu, this.starredOnly, () => toggleStarredOnly(this));
			menu.addItem((item) =>
				item
					.setTitle('Share')
					.setIcon(SHARE_ICON)
					.onClick(() => void shareSchedule(this.contentEl.win, this.shareInput())),
			);
		}
		if (this.file) {
			const file = this.file;
			menu.addItem((item) =>
				item
					.setTitle('Open as Markdown')
					.setIcon('file-text')
					.onClick(() => void openAsMarkdown(this.leaf, file)),
			);
		}
	}

	shareInput(): SharedScheduleInput {
		const now = new Date();
		const today = dayOf(now);
		const dated = [...this.lists.values()].flatMap((list) => unarchived(list.items, now, this.archiveDelay.ms));
		const defaultTime = this.overdueLook.style.defaultReminderTime;
		const filter = { find: findOf(this.filter ?? ''), starredOnly: this.starredOnly, lit: this.litTags };
		const filtered = filterScheduleItems(dated, filter);
		const grouped = this.layout.byList();
		if (this.selectedDay !== null) {
			return {
				mode: 'day',
				dayLabel: fullDayLabel(this.selectedDay, getLanguage()),
				items: itemsForDay(filtered, this.selectedDay, defaultTime),
				byList: grouped,
			};
		}
		const groups = shownScheduleGroups(filtered, today, isFiltered(filter), new Set(), defaultTime);
		return {
			mode: 'groups',
			groups: groups.map(({ group, items }) => ({ name: GROUP_NAMES[group], items })),
			byList: grouped,
		};
	}

	render(): void {
		this.redrawFiltered.cancel();
		if (this.notASchedule) {
			this.filter = null;
			this.starredOnly = false;
			this.litTags = NO_LIT_TAGS;
			this.tagStripExpanded = false;
			this.selectedDay = null;
			removeFilterField(this);
			this.groupButton.hidden = true;
			this.findButton.hidden = true;
			this.shareButton.hidden = true;
			this.draw();
			return;
		}
		this.groupButton.hidden = false;
		this.findButton.hidden = false;
		this.shareButton.hidden = false;
		if (this.filter === null) removeFilterField(this);
		else if (!this.filterField) {
			this.filterField = buildFilterField(this, this.filterSlotEl);
			addStarredToggle(this.filterField);
		}
		this.syncGroupButton();
		syncFilterButton(this.findButton, this);
		syncStarredToggle(this.filterField, this.starredOnly);
		this.draw();
	}

	draw(): void {
		if (this.notASchedule) {
			this.drawn = null;
			this.drawnCalendar = null;
			this.drawnDay = null;
			this.calendarGrid = null;
			this.calendarSlotEl.empty();
			this.removeBlocks();
			this.findPaint.clear();
			this.groupsEl.empty();
			this.groupsEl.createEl('p', { text: "This note isn't a Schedule" });
			this.groupsEl.createEl('button', { text: 'Open as Markdown', cls: OPEN_AS_MARKDOWN_CLASS });
			return;
		}
		const now = new Date();
		const today = dayOf(now);
		const dated = [...this.lists.values()].flatMap((list) => unarchived(list.items, now, this.archiveDelay.ms));
		const overdue = this.overdueLook.style;
		const strip = showsTagStrip(this) ? scheduleStripTags(dated, this.litTags.tags, overdue.defaultReminderTime) : null;
		if (strip) this.litTags = litForStrip(this.litTags, strip);
		const filter = { find: findOf(this.filter ?? ''), starredOnly: this.starredOnly, lit: this.litTags };
		const filtered = filterScheduleItems(dated, filter);
		const markers = calendarDayMarkers(filtered, today, overdue);
		const calendarKey = JSON.stringify([today, this.selectedDay, [...markers]]);
		if (this.calendarGrid === null || calendarKey !== this.drawnCalendar) {
			this.drawnCalendar = calendarKey;
			this.calendarGrid = syncScheduleCalendar(this.calendarSlotEl, this.calendarGrid, {
				today,
				selectedDay: this.selectedDay,
				markers,
				onChoose: (day) => {
					this.selectedDay = this.selectedDay === day ? null : day;
					this.draw();
				},
			});
		}
		const selectedDay = this.selectedDay;
		const dayItems = selectedDay !== null ? itemsForDay(filtered, selectedDay, overdue.defaultReminderTime) : null;
		const filteredOut = selectedDay !== null && dayItems !== null && dayFindsNothing(dated, selectedDay, dayItems, filter);
		const groups = selectedDay !== null ? [] : shownScheduleGroups(filtered, today, isFiltered(filter), this.collapsed, overdue.defaultReminderTime);
		// No row shows its notes, so saving them alone draws nothing again.
		const withoutNotes = (items: readonly ScheduledItem[]) => items.map(({ notes: _notes, ...row }) => row);
		const shown = dayItems !== null ? withoutNotes(dayItems) : groups.map(({ items, ...group }) => ({ ...group, items: withoutNotes(items) }));
		const grouped = this.layout.byList();
		const duplicateNames = grouped ? this.duplicateListNames() : null;
		const drawn = JSON.stringify([today, overdue, dated.length === 0, selectedDay, filteredOut, shown, strip, this.litTags, this.tagStripExpanded, grouped, duplicateNames ? [...duplicateNames].sort() : null]);
		this.drawnDay = today;
		// Rows that show the same still match a new query, as from "mi" to "mil", so they're colored again.
		if (drawn === this.drawn) {
			this.paintFind(filter.find);
			return;
		}
		this.drawn = drawn;
		const scroll = this.scrollEl.scrollTop;
		this.removeBlocks();
		this.groupsEl.empty();
		if (strip) buildTagStrip(this.groupsEl, strip, this.litTags);
		clampTagStripInView(this);
		if (selectedDay !== null) {
			const matched = dayItems ?? [];
			drawSelectedDay(this.groupsEl, selectedDay, today, matched.length > 0, filteredOut, () => this.drawItems(matched, today, grouped, overdue, false, duplicateNames));
		} else {
			if (dated.length === 0) this.groupsEl.createDiv({ cls: 'princelists-schedule-empty', text: "No items have a date. Pick a day with the calendar icon on an item's card." });
			if (scheduleFindsNothing(dated, groups, filter)) this.groupsEl.createDiv({ cls: NO_MATCH_CLASS, text: NO_MATCH_HINT });
			for (const { group, collapsed, count, items } of groups) {
				const heading = this.groupsEl.createDiv({ cls: HEADING_CLASS, text: GROUP_NAMES[group], attr: { role: 'heading', 'aria-level': 2 } });
				if (group === 'today') heading.createSpan({ cls: 'princelists-heading-date', text: fullDayLabel(today, getLanguage()) });
				if (count > 0) heading.createSpan({ cls: 'princelists-heading-count', text: String(count) });
				this.headings.set(heading, group);
				addCollapseArrow(heading, collapsed);
				if (items.length === 0 && !collapsed) {
					const emptyHint = EMPTY_GROUP_HINTS[group];
					if (emptyHint) this.groupsEl.createDiv({ cls: 'princelists-schedule-empty', text: emptyHint });
				} else {
					this.drawItems(items, today, grouped, overdue, true, duplicateNames);
				}
			}
		}
		this.scrollEl.scrollTop = scroll;
		this.paintFind(filter.find);
	}

	private drawItems(items: readonly ScheduledItem[], today: string, grouped: boolean, overdue: OverdueStyle, showsDay: boolean, duplicateNames: Set<string> | null): void {
		if (!grouped) {
			this.drawRows(items, today, { showsList: true, showsDay, overdue });
			return;
		}
		for (const list of byList(items)) {
			const listHeading = this.groupsEl.appendChild(buildListHeading(list, duplicateNames?.has(list.listName.toLowerCase()) ?? false));
			this.listHeadings.set(listHeading, list.listPath);
			this.drawRows(list.items, today, { showsList: false, showsDay, overdue });
		}
	}

	private duplicateListNames(): Set<string> {
		const seen = new Set<string>();
		const duplicates = new Set<string>();
		for (const path of this.lists.keys()) {
			const fileName = path.slice(path.lastIndexOf('/') + 1);
			const key = fileName.replace(/\.md$/i, '').toLowerCase();
			if (seen.has(key)) duplicates.add(key);
			else seen.add(key);
		}
		return duplicates;
	}

	private paintFind(find: Find | null): void {
		this.findPaint.paintAll(Array.from(this.groupsEl.querySelectorAll<HTMLElement>(FIND_SELECTOR)), find);
	}

	/** Colors what Cmd+F's words match in a title once Obsidian has rendered it, while it shows here. */
	markdownRendered(el: HTMLElement): void {
		if (el.hasClass(ITEM_TITLE_CLASS) && this.groupsEl.contains(el)) this.findPaint.paint(el, findOf(this.filter ?? ''));
	}

	private drawRows(items: readonly ScheduledItem[], today: string, options: { showsList: boolean; showsDay: boolean; overdue: OverdueStyle }): void {
		if (items.length === 0) return;
		const list = this.groupsEl.createEl('ul', { cls: ITEMS_CLASS });
		for (const item of items) {
			const { rowEl, block } = buildScheduleRow(this, item, today, options);
			if (block) this.blocks.push(block);
			this.rows.set(rowEl, item);
			list.append(rowEl);
		}
	}

	// Lit while sorted by date, away from the default, as the filter icon is lit while filtering.
	private syncGroupButton(): void {
		const ungrouped = !this.layout.byList();
		this.groupButton.toggleClass('princelists-ungrouped', ungrouped);
		this.groupButton.setAttribute('aria-pressed', String(ungrouped));
	}

	private isUnavailable(): boolean {
		return this.closed || this.awaitingState || this.settingStates > 0 || this.loadingFiles > 0;
	}

	/** True while the view must not hold lists, redraw Schedule UI, or bring back repeating items. */
	isScheduleSuspended(): boolean {
		return this.notASchedule || this.isUnavailable();
	}

	private clearLists(): void {
		// A refresh still reading draws nothing and triggers no comebacks once it finishes.
		this.refreshes++;
		this.updatedPaths = null;
		this.lists.clear();
		this.comeBackFailedOn.clear();
	}

	private removeBlocks(): void {
		for (const block of this.blocks) this.removeChild(block);
		this.blocks = [];
	}
}
