// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MonthGrid, MonthGridOptions } from '../../src/view/month-grid';
import './obsidian-dom';

const { platform } = vi.hoisted(() => ({ platform: { isMobile: false } }));
vi.mock('obsidian', () => ({
	Platform: platform,
	setIcon: () => undefined,
}));

const { buildMonthGrid, focusMonthGrid, monthGridClick, monthGridKeyDown, showChosen, updateMonthGrid } = await import('../../src/view/month-grid');

// Chromium blurs an element the moment it stops being focusable; jsdom doesn't, so this stands in.
beforeEach(() => {
	vi.spyOn(Element.prototype, 'removeAttribute').mockImplementation(function (this: Element, name: string) {
		const wasFocused = name === 'tabindex' && this === document.activeElement;
		this.toggleAttribute(name, false);
		if (wasFocused && this instanceof HTMLElement) this.blur();
	});
});

afterEach(() => {
	vi.restoreAllMocks();
	platform.isMobile = false;
	document.body.replaceChildren();
	document.body.removeAttribute('dir');
});

function gridOn(chosen: string | null, onChoose: MonthGridOptions['onChoose'] = () => undefined, firstDay: MonthGridOptions['firstDay'] = 1): MonthGrid {
	return buildMonthGrid(document.body, { chosen, today: '2026-12-01', language: 'en', firstDay, onChoose });
}

function dayCell(grid: MonthGrid, day: string): HTMLElement {
	const cell = grid.el.querySelector<HTMLElement>(`[data-day="${day}"]`);
	if (!cell) throw new Error(`No cell for ${day}`);
	return cell;
}

function step(grid: MonthGrid, name: 'Previous month' | 'Next month' | 'Previous year' | 'Next year'): HTMLButtonElement {
	const button = grid.el.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`);
	if (!button) throw new Error(`No ${name} button`);
	return button;
}

function press(grid: MonthGrid, from: string, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
	const evt = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...init });
	dayCell(grid, from).dispatchEvent(evt);
	monthGridKeyDown(grid, evt);
	return evt;
}

test('draws the chosen month with today and the chosen day marked', () => {
	const grid = gridOn('2026-12-04');
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('December 2026');
	expect(grid.el.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
	expect(dayCell(grid, '2026-12-04').getAttribute('aria-selected')).toBe('true');
	expect(dayCell(grid, '2026-12-01').getAttribute('aria-current')).toBe('date');
	expect(dayCell(grid, '2026-12-01').classList.contains('is-today')).toBe(true);
	expect(dayCell(grid, '2026-12-04').getAttribute('aria-label')).toBe('Friday, December 4, 2026');
	expect(dayCell(grid, '2026-12-04').tabIndex).toBe(0);
	expect(dayCell(grid, '2026-12-05').tabIndex).toBe(-1);
	expect(grid.el.querySelector('th')?.getAttribute('abbr')).toBe('Monday');
	expect(grid.el.querySelector('th')?.textContent).toBe('Mon');
});

test('starts the week on the first day it is given', () => {
	const grid = gridOn('2026-12-04', undefined, 7);
	expect(grid.el.querySelector('th')?.getAttribute('abbr')).toBe('Sunday');
	expect(grid.el.querySelector('th')?.textContent).toBe('Sun');
	expect(grid.el.querySelectorAll('tbody tr')[0]?.children[2]?.getAttribute('data-day')).toBe('2026-12-01');
});

test('starts focus on today when nothing is chosen', () => {
	const grid = gridOn(null);
	expect(grid.focusDay).toBe('2026-12-01');
	expect(dayCell(grid, '2026-12-01').tabIndex).toBe(0);
});

test('a click on a day chooses it without losing focus, and › shows the next month', () => {
	const chosen: string[] = [];
	const grid = gridOn('2026-12-04', (day) => chosen.push(day));
	const left: (EventTarget | null)[] = [];
	grid.el.addEventListener('focusout', (evt) => left.push(evt.relatedTarget));
	dayCell(grid, '2026-12-10').focus();
	expect(monthGridClick(grid, dayCell(grid, '2026-12-10'))).toBe(true);
	expect(left).toEqual([]);
	expect(chosen).toEqual(['2026-12-10']);
	expect(document.activeElement).toBe(dayCell(grid, '2026-12-10'));
	expect(monthGridClick(grid, step(grid, 'Next month'))).toBe(true);
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('January 2027');
	expect(chosen).toEqual(['2026-12-10']);
	expect(monthGridClick(grid, grid.el)).toBe(false);
});

test('PageDown moves focus to the same day next month', () => {
	const grid = gridOn('2026-12-04');
	focusMonthGrid(grid);
	const evt = press(grid, '2026-12-04', 'PageDown');
	expect(evt.defaultPrevented).toBe(true);
	expect(grid.focusDay).toBe('2027-01-04');
	expect(document.activeElement).toBe(dayCell(grid, '2027-01-04'));
});

test('Shift+PageDown moves focus to the same day next year', () => {
	const grid = gridOn('2026-12-04');
	press(grid, '2026-12-04', 'PageDown', { shiftKey: true });
	expect(grid.focusDay).toBe('2027-12-04');
});

test('Enter and Space choose the focused day', () => {
	const chosen: string[] = [];
	const grid = gridOn('2026-12-04', (day) => chosen.push(day));
	press(grid, '2026-12-04', 'Enter');
	press(grid, '2026-12-04', ' ');
	expect(chosen).toEqual(['2026-12-04', '2026-12-04']);
});

// A mouse press on a day that ends off it focuses the day without a click.
test('keys act on the day that has focus', () => {
	const chosen: string[] = [];
	const grid = gridOn('2026-12-04', (day) => chosen.push(day));
	press(grid, '2026-12-10', 'ArrowRight');
	expect(grid.focusDay).toBe('2026-12-11');
	press(grid, '2026-12-14', 'Enter');
	expect(chosen).toEqual(['2026-12-14']);
});

test('leaves keys it does not own to the page', () => {
	const grid = gridOn('2026-12-04');
	expect(press(grid, '2026-12-04', 'a').defaultPrevented).toBe(false);
	expect(press(grid, '2026-12-04', 'ArrowLeft', { altKey: true }).defaultPrevented).toBe(false);
	expect(grid.focusDay).toBe('2026-12-04');
});

test('swaps Left and Right in a right-to-left page', () => {
	document.body.setAttribute('dir', 'rtl');
	const grid = gridOn('2026-12-04');
	press(grid, '2026-12-04', 'ArrowLeft');
	expect(grid.focusDay).toBe('2026-12-05');
});

test('showChosen keeps the month paged to unless the chosen day changes', () => {
	const grid = gridOn('2026-12-04');
	monthGridClick(grid, step(grid, 'Next month'));
	showChosen(grid, '2026-12-04');
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('January 2027');
	showChosen(grid, '2026-12-05');
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('December 2026');
	expect(dayCell(grid, '2026-12-05').getAttribute('aria-selected')).toBe('true');
});

test('showChosen goes to today once the chosen day is removed, and keeps a month paged to after that', () => {
	const grid = gridOn('2027-03-02');
	showChosen(grid, null);
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('December 2026');
	expect(dayCell(grid, '2026-12-01').tabIndex).toBe(0);
	expect(grid.el.querySelector('[aria-selected="true"]')).toBeNull();

	monthGridClick(grid, step(grid, 'Next month'));
	showChosen(grid, null);
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('January 2027');
});

// jsdom fires no focusout on a removed element, so each step checks that the focused element is the
// same one, still attached: a grid that rebuilt itself and focused the new cell would fail.
test('keeps focus across a redraw', () => {
	const grid = gridOn('2026-12-04', (day) => showChosen(grid, day));

	const tenth = dayCell(grid, '2026-12-10');
	tenth.focus();
	monthGridClick(grid, tenth);
	expect(document.activeElement).toBe(tenth);
	expect(tenth.isConnected).toBe(true);

	const last = dayCell(grid, '2026-12-31');
	showChosen(grid, '2026-12-31');
	last.focus();
	press(grid, '2026-12-31', 'PageDown');
	expect(last.isConnected).toBe(true);
	expect(document.activeElement).toBe(dayCell(grid, '2027-01-31'));

	const next = step(grid, 'Next month');
	next.focus();
	monthGridClick(grid, next);
	expect(document.activeElement).toBe(next);
	expect(next.isConnected).toBe(true);
});

test('moves focus into the grid before hiding the button that holds it, or giving its cell another day', () => {
	const grid = gridOn('0001-02-15');
	const previous = step(grid, 'Previous month');
	previous.focus();
	monthGridClick(grid, previous);
	expect(previous.hidden).toBe(true);
	expect(document.activeElement).toBe(dayCell(grid, '0001-01-15'));

	const sixRows = gridOn('2026-08-31');
	sixRows.el.querySelectorAll<HTMLElement>('tbody tr')[5]?.querySelector<HTMLElement>('td')?.focus();
	showChosen(sixRows, '2026-09-01');
	expect(document.activeElement).toBe(dayCell(sixRows, '2026-09-01'));
});

test('hides ‹ in January 0001', () => {
	const grid = gridOn('0001-01-15');
	expect(step(grid, 'Previous month').hidden).toBe(true);
	expect(step(grid, 'Next month').hidden).toBe(false);
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('January 1');
});

test('hides › in December 9999', () => {
	const grid = gridOn('9999-12-31');
	expect(step(grid, 'Next month').hidden).toBe(true);
	expect(press(grid, '9999-12-31', 'ArrowRight').defaultPrevented).toBe(true);
	expect(grid.focusDay).toBe('9999-12-31');
});

test('shows six weeks in every month, with the next and last months\' days dimmed', () => {
	const rows = (grid: MonthGrid) => Array.from(grid.el.querySelectorAll<HTMLElement>('tbody tr'));
	const february = gridOn('2027-02-01');
	expect(rows(february).map((row) => [row.querySelectorAll('[data-day]').length, row.hidden])).toEqual([
		[7, false], [7, false], [7, false], [7, false], [7, false], [7, false],
	]);
	expect(dayCell(february, '2027-03-01').classList.contains('princelists-month-grid-outside')).toBe(true);
	expect(dayCell(february, '2027-02-28').classList.contains('princelists-month-grid-outside')).toBe(false);
});

test('a click on the next month\'s day chooses it and shows its month', () => {
	const chosen: string[] = [];
	const grid = gridOn('2026-12-04', (day) => chosen.push(day));
	monthGridClick(grid, dayCell(grid, '2027-01-02'));
	expect(chosen).toEqual(['2027-01-02']);
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('January 2027');
	expect(document.activeElement).toBe(dayCell(grid, '2027-01-02'));
	expect(dayCell(grid, '2027-01-02').classList.contains('princelists-month-grid-outside')).toBe(false);
});

function title(grid: MonthGrid): HTMLButtonElement {
	const button = grid.el.querySelector<HTMLButtonElement>('button.princelists-month-grid-title');
	if (!button) throw new Error('No title button');
	return button;
}

function monthButton(grid: MonthGrid, monthIndex: number): HTMLButtonElement {
	const button = grid.el.querySelector<HTMLButtonElement>(`[data-month="${monthIndex}"]`);
	if (!button) throw new Error(`No button for month ${monthIndex}`);
	return button;
}

const isShown = (el: Element | null) => el !== null && !el.classList.contains('princelists-month-grid-unshown');

test('a click on the title shows the year\'s months in the days\' place, and ‹ and › step a year', () => {
	const grid = gridOn('2026-12-04');
	monthGridClick(grid, title(grid));
	expect(title(grid).textContent).toBe('2026');
	expect(isShown(grid.el.querySelector('table'))).toBe(false);
	expect(isShown(grid.el.querySelector('.princelists-month-grid-months'))).toBe(true);
	expect(monthButton(grid, 0).textContent).toBe('Jan');
	expect(monthButton(grid, 11).getAttribute('aria-label')).toBe('December 2026');
	expect(monthButton(grid, 11).classList.contains('is-shown')).toBe(true);

	monthGridClick(grid, step(grid, 'Previous year'));
	expect(title(grid).textContent).toBe('2025');
	expect(monthButton(grid, 11).getAttribute('aria-label')).toBe('December 2025');
});

test('choosing a month shows its days, on the same day of the month where it has one, without choosing it', () => {
	const chosen: string[] = [];
	const grid = gridOn('2026-12-31', (day) => chosen.push(day));
	monthGridClick(grid, title(grid));
	monthGridClick(grid, step(grid, 'Next year'));
	monthButton(grid, 1).focus();
	monthGridClick(grid, monthButton(grid, 1));
	expect(title(grid).textContent).toBe('February 2027');
	expect(isShown(grid.el.querySelector('table'))).toBe(true);
	expect(isShown(grid.el.querySelector('.princelists-month-grid-months'))).toBe(false);
	expect(grid.focusDay).toBe('2027-02-28');
	expect(document.activeElement).toBe(dayCell(grid, '2027-02-28'));
	expect(step(grid, 'Next month').hidden).toBe(false);
	expect(chosen).toEqual([]);
});

test('a click on the title opens the months and another goes back to the days, which the title says', () => {
	const grid = gridOn('2026-12-04');
	expect(title(grid).getAttribute('aria-expanded')).toBe('false');
	monthGridClick(grid, title(grid));
	expect(title(grid).getAttribute('aria-expanded')).toBe('true');
	monthGridClick(grid, title(grid));
	expect(title(grid).textContent).toBe('December 2026');
	expect(isShown(grid.el.querySelector('table'))).toBe(true);
	expect(title(grid).getAttribute('aria-expanded')).toBe('false');
});

test('hides ‹ in year 1 and › in year 9999 while choosing a month', () => {
	const first = gridOn('0001-06-15');
	monthGridClick(first, title(first));
	expect(step(first, 'Previous year').hidden).toBe(true);
	expect(step(first, 'Next year').hidden).toBe(false);

	const last = gridOn('9999-06-15');
	monthGridClick(last, title(last));
	expect(step(last, 'Next year').hidden).toBe(true);
});

test('a new chosen day goes back to the days', () => {
	const grid = gridOn('2026-12-04');
	monthGridClick(grid, title(grid));
	showChosen(grid, '2026-12-05');
	expect(title(grid).textContent).toBe('December 2026');
	expect(isShown(grid.el.querySelector('table'))).toBe(true);
});

test('marks itself for touch sizes on a phone or tablet only', () => {
	expect(gridOn('2026-12-04').el.hasClass('princelists-is-mobile')).toBe(false);
	platform.isMobile = true;
	expect(gridOn('2026-12-04').el.hasClass('princelists-is-mobile')).toBe(true);
});

test('writes the live title only when the month changes', () => {
	const grid = gridOn('2026-12-04');
	const title = grid.el.querySelector('[aria-live]');
	const written = vi.spyOn(title as HTMLElement, 'setText');
	monthGridClick(grid, dayCell(grid, '2026-12-10'));
	expect(written).not.toHaveBeenCalled();
	monthGridClick(grid, step(grid, 'Next month'));
	expect(written).toHaveBeenCalledWith('January 2027');
});

test('draws day markers with color and done classes and announces item counts', () => {
	const markers = new Map([
		['2026-12-01', { count: 1, hasOpen: true, color: 'blue' as const }],
		['2026-12-04', { count: 3, hasOpen: true, color: 'none' as const }],
		['2026-12-05', { count: 2, hasOpen: false, color: 'none' as const }],
	]);
	const grid = buildMonthGrid(document.body, { chosen: null, today: '2026-12-01', language: 'en', firstDay: 1, onChoose: () => undefined, markers });

	const todayDot = dayCell(grid, '2026-12-01').querySelector('.princelists-month-grid-dot');
	expect(todayDot?.classList.contains('princelists-month-grid-dot-blue')).toBe(true);
	expect(todayDot?.getAttribute('aria-hidden')).toBe('true');
	expect(dayCell(grid, '2026-12-01').getAttribute('aria-label')).toBe('Tuesday, December 1, 2026, 1 item');

	const plainDot = dayCell(grid, '2026-12-04').querySelector('.princelists-month-grid-dot');
	expect(plainDot).not.toBeNull();
	expect(plainDot?.classList.contains('princelists-month-grid-dot-done')).toBe(false);
	expect(dayCell(grid, '2026-12-04').getAttribute('aria-label')).toBe('Friday, December 4, 2026, 3 items');

	const doneDot = dayCell(grid, '2026-12-05').querySelector('.princelists-month-grid-dot');
	expect(doneDot?.classList.contains('princelists-month-grid-dot-done')).toBe(true);
	expect(dayCell(grid, '2026-12-05').getAttribute('aria-label')).toBe('Saturday, December 5, 2026, 2 items');

	expect(dayCell(grid, '2026-12-06').querySelector('.princelists-month-grid-dot')).toBeNull();
});

test('updateMonthGrid keeps the browsed month when chosen clears and updates markers', () => {
	const grid = buildMonthGrid(document.body, { chosen: null, today: '2026-12-01', language: 'en', firstDay: 1, onChoose: () => undefined, showTodayButton: true });
	const todayBtn = grid.el.querySelector<HTMLButtonElement>('.princelists-month-grid-today');
	expect(todayBtn?.hidden).toBe(true);

	monthGridClick(grid, step(grid, 'Next month'));
	expect(todayBtn?.hidden).toBe(false);

	updateMonthGrid(grid, { chosen: '2027-01-15', markers: new Map([['2027-01-15', { count: 1, hasOpen: true, color: 'purple' }]]) });
	expect(dayCell(grid, '2027-01-15').getAttribute('aria-selected')).toBe('true');
	expect(dayCell(grid, '2027-01-15').querySelector('.princelists-month-grid-dot-purple')).not.toBeNull();

	updateMonthGrid(grid, { chosen: null });
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('January 2027');
	expect(grid.el.querySelector('[aria-selected="true"]')).toBeNull();

	todayBtn?.focus();
	monthGridClick(grid, todayBtn as HTMLElement);
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('December 2026');
	expect(todayBtn?.hidden).toBe(true);
	expect(document.activeElement).toBe(dayCell(grid, '2026-12-01'));
});

test('updateMonthGrid moves the today marker across a month boundary and unhides Today', () => {
	const grid = buildMonthGrid(document.body, { chosen: null, today: '2026-12-31', language: 'en', firstDay: 1, onChoose: () => undefined, showTodayButton: true });
	const todayBtn = grid.el.querySelector<HTMLButtonElement>('.princelists-month-grid-today');
	expect(dayCell(grid, '2026-12-31').classList.contains('is-today')).toBe(true);
	expect(dayCell(grid, '2026-12-31').getAttribute('aria-current')).toBe('date');
	expect(todayBtn?.hidden).toBe(true);

	updateMonthGrid(grid, { today: '2027-01-01' });
	expect(dayCell(grid, '2026-12-31').classList.contains('is-today')).toBe(false);
	expect(dayCell(grid, '2026-12-31').getAttribute('aria-current')).toBeNull();
	expect(dayCell(grid, '2027-01-01').classList.contains('is-today')).toBe(true);
	expect(dayCell(grid, '2027-01-01').getAttribute('aria-current')).toBe('date');
	expect(todayBtn?.hidden).toBe(false);
});

test('Today shows while picking a month and exits picking mode, and updateMonthGrid clears removed markers', () => {
	const grid = buildMonthGrid(document.body, {
		chosen: null,
		today: '2026-12-01',
		language: 'en',
		firstDay: 1,
		onChoose: () => undefined,
		markers: new Map([['2026-12-01', { count: 2, hasOpen: true, color: 'blue' }]]),
		showTodayButton: true,
	});
	const todayBtn = grid.el.querySelector<HTMLButtonElement>('.princelists-month-grid-today')!;
	expect(todayBtn.hidden).toBe(true);

	monthGridClick(grid, title(grid));
	expect(todayBtn.hidden).toBe(false);
	monthGridClick(grid, todayBtn);
	expect(todayBtn.hidden).toBe(true);
	expect(isShown(grid.el.querySelector('.princelists-month-grid-months'))).toBe(false);

	updateMonthGrid(grid, { markers: new Map() });
	expect(dayCell(grid, '2026-12-01').querySelector('.princelists-month-grid-dot')).toBeNull();
	expect(dayCell(grid, '2026-12-01').getAttribute('aria-label')).toBe('Tuesday, December 1, 2026');
});

test('formats Gregorian months and days in Persian instead of mixing Persian month names over Gregorian days (#653)', () => {
	const grid = buildMonthGrid(document.body, { chosen: null, today: '2026-12-25', language: 'fa', firstDay: 6, onChoose: () => undefined });
	const expectedTitle = new Intl.DateTimeFormat('fa', { month: 'long', year: 'numeric', calendar: 'gregory', timeZone: 'UTC' }).format(
		new Date(Date.UTC(2026, 11, 1)),
	);
	const expectedDay = new Intl.DateTimeFormat('fa', { dateStyle: 'full', calendar: 'gregory', timeZone: 'UTC' }).format(
		new Date(Date.UTC(2026, 11, 25)),
	);
	const expectedShortDec = new Intl.DateTimeFormat('fa', { month: 'short', calendar: 'gregory', timeZone: 'UTC' }).format(
		new Date(Date.UTC(2024, 11, 1)),
	);
	const expectedYear = new Intl.DateTimeFormat('fa', { year: 'numeric', calendar: 'gregory', timeZone: 'UTC' }).format(
		new Date(Date.UTC(2026, 0, 1)),
	);

	expect(title(grid).textContent).toBe(expectedTitle);
	expect(dayCell(grid, '2026-12-25').getAttribute('aria-label')).toBe(expectedDay);
	expect(monthButton(grid, 11).textContent).toBe(expectedShortDec);

	monthGridClick(grid, title(grid));
	const decYearTitle = title(grid).textContent;
	expect(decYearTitle).toBe(expectedYear);

	const janGrid = buildMonthGrid(document.body, { chosen: null, today: '2026-01-15', language: 'fa', firstDay: 6, onChoose: () => undefined });
	monthGridClick(janGrid, title(janGrid));
	expect(title(janGrid).textContent).toBe(decYearTitle);
});
