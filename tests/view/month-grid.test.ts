// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import type { MonthGrid, MonthGridOptions } from '../../src/view/month-grid';
import './obsidian-dom';

vi.mock('obsidian', () => ({
	Platform: { isMobile: false },
	setIcon: () => undefined,
}));

const { buildMonthGrid, showChosen } = await import('../../src/view/month-grid');

afterEach(() => {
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

test('moves focus into the grid before hiding the row that holds it', () => {
	const sixRows = gridOn('2026-08-31');
	sixRows.el.querySelectorAll<HTMLElement>('tbody tr')[5]?.querySelector<HTMLElement>('td')?.focus();
	showChosen(sixRows, '2026-09-01');
	expect(document.activeElement).toBe(dayCell(sixRows, '2026-09-01'));
});

test('hides ‹ in January 0001', () => {
	const grid = gridOn('0001-01-15');
	expect(grid.el.querySelector<HTMLElement>('[aria-label="Previous month"]')?.hidden).toBe(true);
	expect(grid.el.querySelector<HTMLElement>('[aria-label="Next month"]')?.hidden).toBe(false);
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('January 1');
});

test('hides › in December 9999', () => {
	const grid = gridOn('9999-12-31');
	expect(grid.el.querySelector<HTMLElement>('[aria-label="Next month"]')?.hidden).toBe(true);
});

test('shows only the rows a month needs', () => {
	const rows = (grid: MonthGrid) => Array.from(grid.el.querySelectorAll<HTMLElement>('tbody tr')).filter((row) => !row.hidden).length;
	expect(rows(gridOn('2027-02-01'))).toBe(4);
	expect(rows(gridOn('2026-08-15'))).toBe(6);
});
