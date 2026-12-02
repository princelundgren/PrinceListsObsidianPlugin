import { getLanguage, Modal, Platform, type App } from 'obsidian';
import { firstWeekday } from '../core/month-grid';
import { dayAfter, dayOf } from '../core/when';
import { buildDayChoices, SELECTOR_CLASS } from './date-selector';
import { targetOf } from './dom';
import { buildMonthGrid, focusMonthGrid, monthGridClick, monthGridKeyDown } from './month-grid';

/**
 * The selection's "Set date": Today, Tomorrow and a month grid, opened on `chosen`'s month with it
 * chosen, else on today's month with none. Choosing a day closes it, then hands the day (YYYY-MM-DD)
 * to `onSet`. Only on desktop does the grid take focus as it opens, so no keyboard rises elsewhere.
 */
export class DateModal extends Modal {
	constructor(
		app: App,
		private readonly chosen: string | null,
		private readonly onSet: (day: string) => void,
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
			chosen: this.chosen,
			today: dayOf(new Date()),
			language: getLanguage(),
			firstDay: firstWeekday(navigator.language),
			onChoose: (day) => this.set(day),
		});
		// The modal's own elements, which closing it removes with the listeners.
		today.addEventListener('click', () => this.set(dayOf(new Date())));
		tomorrow.addEventListener('click', () => this.set(dayAfter(new Date())));
		el.addEventListener('click', (evt) => {
			const target = targetOf(evt);
			if (target) monthGridClick(grid, target);
		});
		el.addEventListener('keydown', (evt) => monthGridKeyDown(grid, evt));
		if (Platform.isDesktop) focusMonthGrid(grid);
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	private set(day: string): void {
		this.close();
		this.onSet(day);
	}
}
