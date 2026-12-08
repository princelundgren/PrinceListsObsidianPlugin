import { getLanguage, Modal, Platform, type App } from 'obsidian';
import type { CommonTime } from '../core/group-edits';
import { firstWeekday } from '../core/month-grid';
import { typedTime } from '../core/typed-time';
import { dayAfter, dayOf } from '../core/when';
import { buildDayChoices, SELECTOR_CLASS } from './date-selector';
import { targetOf } from './dom';
import { buildMonthGrid, focusMonthGrid, monthGridClick, monthGridKeyDown, showChosen, type MonthGrid } from './month-grid';
import { buildTimeRow, showTime, type TimeRow } from './time-row';

/** What the selection's "Set date" reads from the selected items and writes to all of them. */
export interface SelectionDates {
	/** The When every selected item has, or null. */
	when(): string | null;
	time(): CommonTime;
	setDay(day: string): void;
	addTime(): void;
	setTime(time: string): void;
	removeTime(): void;
}

/**
 * The selection's "Set date": Today, Tomorrow, a month grid and a time row, each of which sets every
 * selected item and leaves it open. `refresh` shows the items as they now read. Only on desktop does
 * the grid take focus as it opens, so no keyboard rises elsewhere.
 */
export class DateModal extends Modal {
	private grid: MonthGrid | null = null;
	private timeRow: TimeRow | null = null;

	constructor(
		app: App,
		private readonly dates: SelectionDates,
		private readonly closed: () => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Set date');
		// A phone's modal takes the screen's width; elsewhere it's as wide as the card's date selector.
		if (!Platform.isPhone) this.modalEl.addClass('princelists-date-modal');
		const el = this.contentEl.createDiv({ cls: SELECTOR_CLASS });
		el.toggleClass('princelists-is-mobile', Platform.isMobile);
		const { today, tomorrow } = buildDayChoices(el);
		const grid = buildMonthGrid(el, {
			chosen: this.dates.when(),
			today: dayOf(new Date()),
			language: getLanguage(),
			firstDay: firstWeekday(navigator.language),
			onChoose: (day) => this.dates.setDay(day),
		});
		const timeRow = buildTimeRow(el);
		this.grid = grid;
		this.timeRow = timeRow;
		// Its content is outside the view, so it takes its own clicks, changes and keys, which closing
		// it removes with its elements.
		el.addEventListener('click', (evt) => {
			const target = targetOf(evt);
			if (!target) return;
			if (today.contains(target)) this.dates.setDay(dayOf(new Date()));
			else if (tomorrow.contains(target)) this.dates.setDay(dayAfter(new Date()));
			else if (timeRow.addTime.contains(target)) this.dates.addTime();
			else if (timeRow.removeTime.contains(target)) this.dates.removeTime();
			else monthGridClick(grid, target);
		});
		el.addEventListener('change', (evt) => {
			if (evt.target === timeRow.time) this.writeTime();
		});
		el.addEventListener('keydown', (evt) => {
			// A text input's change comes only on blur, so Enter writes too.
			if (evt.target === timeRow.time && evt.key === 'Enter' && !evt.isComposing && timeRow.time.type !== 'time') {
				evt.preventDefault();
				this.writeTime();
			} else {
				monthGridKeyDown(grid, evt);
			}
		});
		this.refresh();
		if (Platform.isDesktop) focusMonthGrid(grid);
	}

	/**
	 * Shows the items' date in the grid, and in the time row Add time while none has a time, else the
	 * field and ×: their time, or "Mixed" when they differ, as the text field's placeholder or after
	 * the label of a time input, which shows none. The field keeps what it shows while it has focus. On
	 * desktop a control that hides as it's used hands its focus to the one that shows.
	 */
	refresh(): void {
		const { grid, timeRow } = this;
		if (!grid || !timeRow) return;
		showChosen(grid, this.dates.when());
		const time = this.dates.time();
		const focused = timeRow.row.doc.activeElement;
		timeRow.addTime.toggle(time.kind === 'none');
		timeRow.time.toggle(time.kind !== 'none');
		timeRow.removeTime.toggle(time.kind !== 'none');
		timeRow.time.placeholder = time.kind === 'mixed' ? 'Mixed' : '';
		timeRow.mixed.toggle(time.kind === 'mixed' && timeRow.time.type === 'time');
		if (focused !== timeRow.time) this.showItemsTime(time);
		if (!Platform.isDesktop || !focused?.instanceOf(HTMLElement) || focused.isShown()) return;
		if (focused === timeRow.addTime) timeRow.time.focus();
		else if (timeRow.row.contains(focused)) timeRow.addTime.focus();
	}

	override onClose(): void {
		this.contentEl.empty();
		this.grid = null;
		this.timeRow = null;
		this.closed();
	}

	// The time the text field's text names, or the time input's time. Text that names none shows the
	// items' time again; an empty time input writes nothing, since it is empty while a part is retyped.
	private writeTime(): void {
		const field = this.timeRow?.time;
		if (!field) return;
		const time = field.type === 'time' ? field.value || null : typedTime(field.value, getLanguage());
		if (time === null) {
			if (field.type !== 'time') this.showItemsTime(this.dates.time());
			return;
		}
		showTime(field, time);
		this.dates.setTime(time);
	}

	private showItemsTime(time: CommonTime): void {
		const field = this.timeRow?.time;
		if (!field) return;
		if (time.kind === 'same') showTime(field, time.time);
		else field.value = '';
	}
}
