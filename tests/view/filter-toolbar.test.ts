// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { addArchivedToggle, addStarredToggle, ARCHIVED_TOGGLE_CLASS, STARRED_TOGGLE_CLASS, type FilterField } from '../../src/view/filter';
import './obsidian-dom';

vi.mock('obsidian', () => ({
	setIcon: (el: HTMLElement, icon: string) => { el.dataset.icon = icon; },
	setTooltip: (el: HTMLElement, tip: string) => { el.setAttribute('aria-label', tip); },
}));

afterEach(() => {
	document.body.replaceChildren();
});

describe('filter row toggles', () => {
	test('renders Starred and Archived pill toggles with icon and label spans', () => {
		const rowEl = document.body.appendChild(document.createElement('div'));
		const field = { rowEl, inputEl: document.createElement('input') } as FilterField;

		addStarredToggle(field);
		addArchivedToggle(field);

		const starred = rowEl.querySelector<HTMLElement>(`.${STARRED_TOGGLE_CLASS}`);
		const archived = rowEl.querySelector<HTMLElement>(`.${ARCHIVED_TOGGLE_CLASS}`);
		expect(starred?.querySelector<HTMLElement>('.princelists-filter-toggle-icon')?.dataset.icon).toBe('star');
		expect(starred?.querySelector('.princelists-filter-toggle-icon')?.getAttribute('aria-hidden')).toBe('true');
		expect(starred?.querySelector('.princelists-filter-toggle-label')?.textContent).toBe('Starred');
		expect(starred?.getAttribute('aria-label')).toBe('Show starred only');
		expect(archived?.querySelector<HTMLElement>('.princelists-filter-toggle-icon')?.dataset.icon).toBe('square-check-big');
		expect(archived?.querySelector('.princelists-filter-toggle-icon')?.getAttribute('aria-hidden')).toBe('true');
		expect(archived?.querySelector('.princelists-filter-toggle-label')?.textContent).toBe('Archived');
	});
});
