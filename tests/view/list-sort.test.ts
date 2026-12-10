// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ListSort } from '../../src/core/sort';
import { SORT_TOGGLE_CLASS, type FilterField } from '../../src/view/filter';
import { addSortMenuItem, addSortToggle, openSortMenu, setListSort, syncSortToggle } from '../../src/view/list-sort';
import type { Menu, TFile } from 'obsidian';
import type { PrinceListView } from '../../src/view/list-view';
import './obsidian-dom';

interface RecordedMenuItem {
	title: string;
	icon?: string;
	checked?: boolean;
	click?: () => void;
}

const menus: { items: RecordedMenuItem[]; hideCallbacks: (() => void)[]; hide: () => void }[] = [];

vi.mock('obsidian', async (importOriginal) => {
	const actual = await importOriginal<Record<string, unknown>>();
	return {
		...actual,
		AbstractInputSuggest: class {},
		Component: class {},
		ItemView: class {},
		Modal: class {},
		Notice: class {},
		Platform: { isMobile: false, isPhone: false },
		TextFileView: class {},
		Menu: class {
			items: RecordedMenuItem[] = [];
			hideCallbacks: (() => void)[] = [];
			constructor() {
				menus.push(this);
			}
			addItem(cb: (item: unknown) => void) {
				const record: RecordedMenuItem = { title: '' };
				const api = {
					setTitle(t: string) {
						record.title = t;
						return api;
					},
					setIcon(icon: string) {
						record.icon = icon;
						return api;
					},
					setChecked(checked: boolean) {
						record.checked = checked;
						return api;
					},
					onClick(fn: () => void) {
						record.click = fn;
						return api;
					},
				};
				cb(api);
				this.items.push(record);
				return this;
			}
			addSeparator() {
				return this;
			}
			onHide(cb: () => void) {
				this.hideCallbacks.push(cb);
				return this;
			}
			hide() {
				for (const cb of this.hideCallbacks.splice(0)) cb();
			}
			showAtPosition() {
				return this;
			}
		},
		setIcon: (el: HTMLElement, icon: string) => {
			el.dataset.icon = icon;
		},
		setTooltip: (el: HTMLElement, tip: string) => {
			el.setAttribute('aria-label', tip);
		},
	};
});

afterEach(() => {
	document.body.replaceChildren();
	menus.length = 0;
});

function fakeView(sortBy: ListSort = 'none', filter: string | null = null): PrinceListView & { renders: number } {
	const view = {
		sortBy,
		filter,
		shownMenu: null,
		contentEl: document.body,
		renders: 0,
		render() {
			view.renders++;
		},
	};
	return view as unknown as PrinceListView & { renders: number };
}

describe('list sort pill and menu', () => {
	test('renders and syncs the Sort pill label, class, aria-pressed, and tooltip', () => {
		const rowEl = document.body.appendChild(document.createElement('div'));
		const field = { rowEl, inputEl: document.createElement('input') } as FilterField;

		addSortToggle(field);
		const button = rowEl.querySelector<HTMLElement>(`.${SORT_TOGGLE_CLASS}`)!;
		expect(button.getAttribute('aria-haspopup')).toBe('menu');
		expect(button.getAttribute('aria-pressed')).toBe('false');
		expect(button.querySelector('.princelists-filter-toggle-label')?.textContent).toBe('Sort');
		expect(button.getAttribute('aria-label')).toBe('Sort items');

		syncSortToggle(field, 'date');
		expect(button.classList.contains('princelists-sorted')).toBe(true);
		expect(button.getAttribute('aria-pressed')).toBe('true');
		expect(button.querySelector('.princelists-filter-toggle-label')?.textContent).toBe('By date');
		expect(button.getAttribute('aria-label')).toBe('Sort: By date');

		syncSortToggle(field, 'none');
		expect(button.classList.contains('princelists-sorted')).toBe(false);
		expect(button.getAttribute('aria-pressed')).toBe('false');
		expect(button.querySelector('.princelists-filter-toggle-label')?.textContent).toBe('Sort');
		expect(button.getAttribute('aria-label')).toBe('Sort items');
	});

	test('setListSort opens the filter row when closed and does not re-render on no-op', () => {
		const view = fakeView('none', null);
		setListSort(view, 'alpha');
		expect(view.sortBy).toBe('alpha');
		expect(view.filter).toBe('');
		expect(view.renders).toBe(1);

		setListSort(view, 'alpha');
		expect(view.renders).toBe(1);

		setListSort(view, 'none');
		expect(view.sortBy).toBe('none');
		expect(view.renders).toBe(2);
	});

	test('openSortMenu checks the active option and toggles it back to none when clicked again', () => {
		const anchor = document.body.appendChild(document.createElement('button'));
		const view = fakeView('starred', '');

		openSortMenu(view, anchor);
		const menu = menus[0]!;
		expect(menu.items.map((i) => i.title)).toEqual([
			'Default order',
			'By date',
			'Starred first',
			'Alphabetical (A–Z)',
			'Unticked before ticked',
		]);
		expect(menu.items.map((i) => i.icon)).toEqual([
			'list',
			'calendar',
			'star',
			'arrow-down-az',
			'square-check-big',
		]);
		expect(menu.items.find((i) => i.title === 'Starred first')?.checked).toBe(true);
		expect(menu.items.find((i) => i.title === 'Default order')?.checked).toBe(false);

		menu.items.find((i) => i.title === 'Starred first')?.click?.();
		expect(view.sortBy).toBe('none');
	});

	test('addSortMenuItem opens the sort menu after the parent menu hides, and aborts if view closed or file changed', async () => {
		const { Menu: MockMenu } = await import('obsidian');
		const fileA = { path: 'A.md' } as TFile;
		const fileB = { path: 'B.md' } as TFile;
		const view = Object.assign(fakeView('none', null), { file: fileA, viewClosed: false, filterField: null, listTitleEl: null });

		const parent1 = new MockMenu() as unknown as Menu & { hide: () => void };
		addSortMenuItem(view, parent1);
		expect(menus[0]?.items[0]?.title).toBe('Sort…');
		menus[0]?.items[0]?.click?.();
		expect(menus).toHaveLength(1);
		parent1.hide();
		expect(menus).toHaveLength(2);
		expect(menus[1]?.items[0]?.title).toBe('Default order');

		// Aborts if the view closes before the parent menu finishes hiding.
		const parent2 = new MockMenu() as unknown as Menu & { hide: () => void };
		addSortMenuItem(view, parent2);
		menus[2]?.items[0]?.click?.();
		view.viewClosed = true;
		parent2.hide();
		expect(menus).toHaveLength(3);

		// Aborts if the view switches files before the parent menu finishes hiding.
		view.viewClosed = false;
		const parent3 = new MockMenu() as unknown as Menu & { hide: () => void };
		addSortMenuItem(view, parent3);
		menus[3]?.items[0]?.click?.();
		view.file = fileB;
		parent3.hide();
		expect(menus).toHaveLength(4);
	});
});
