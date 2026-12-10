import { Menu, setIcon, setTooltip } from 'obsidian';
import type { ListSort } from '../core/sort';
import { SORT_TOGGLE_CLASS, type FilterField } from './filter';
import type { PrinceListView } from './list-view';
import { onMenuHide } from './menu-anchor';
import { showViewMenu } from './menu-press';

export const SORT_ICON = 'arrow-up-down';

interface SortChoice {
	readonly value: Exclude<ListSort, 'none'>;
	readonly label: string;
	readonly shortLabel: string;
	readonly icon: string;
}

const SORT_CHOICES: readonly SortChoice[] = [
	{ value: 'date', label: 'By date', shortLabel: 'By date', icon: 'calendar' },
	{ value: 'starred', label: 'Starred first', shortLabel: 'Starred', icon: 'star' },
	{ value: 'alpha', label: 'Alphabetical (A–Z)', shortLabel: 'A–Z', icon: 'arrow-down-az' },
	{ value: 'unticked', label: 'Unticked before ticked', shortLabel: 'Unticked', icon: 'square-check-big' },
];

export function addSortToggle(field: FilterField): void {
	const button = field.rowEl.createEl('button', {
		cls: SORT_TOGGLE_CLASS,
		attr: { 'aria-haspopup': 'menu', 'aria-pressed': 'false' },
	});
	setIcon(button.createSpan({ cls: 'princelists-filter-toggle-icon', attr: { 'aria-hidden': 'true' } }), SORT_ICON);
	button.createSpan({ cls: 'princelists-filter-toggle-label', text: 'Sort' });
	setTooltip(button, 'Sort items');
}

/** Updates the filter row's sort pill label, pressed state, and tooltip to match `sortBy`. */
export function syncSortToggle(field: FilterField | null, sortBy: ListSort): void {
	const button = field?.rowEl.querySelector<HTMLElement>(`.${SORT_TOGGLE_CLASS}`);
	if (!button) return;
	const active = SORT_CHOICES.find((choice) => choice.value === sortBy);
	const sorted = active !== undefined;
	button.toggleClass('princelists-sorted', sorted);
	button.setAttribute('aria-pressed', String(sorted));
	const label = button.querySelector<HTMLElement>('.princelists-filter-toggle-label');
	if (label) label.textContent = active ? active.shortLabel : 'Sort';
	setTooltip(button, active ? `Sort: ${active.label}` : 'Sort items');
}

/**
 * Sets the view-only sort order. Turning a sort on while the filter row is closed opens the row
 * without focusing the search box, so the active sort pill stays visible and closing the row clears it.
 */
export function setListSort(view: PrinceListView, sort: ListSort): void {
	if (view.sortBy === sort) return;
	view.sortBy = sort;
	if (sort !== 'none' && view.filter === null) view.filter = '';
	view.render();
}

/** Opens the view-only sort menu anchored below `anchorEl`. */
export function openSortMenu(view: PrinceListView, anchorEl: HTMLElement): void {
	const menu = new Menu();
	menu.addItem((item) =>
		item
			.setTitle('Default order')
			.setIcon('list')
			.setChecked(view.sortBy === 'none')
			.onClick(() => setListSort(view, 'none')),
	);
	menu.addSeparator();
	for (const choice of SORT_CHOICES) {
		menu.addItem((item) =>
			item
				.setTitle(choice.label)
				.setIcon(choice.icon)
				.setChecked(view.sortBy === choice.value)
				.onClick(() => setListSort(view, view.sortBy === choice.value ? 'none' : choice.value)),
		);
	}
	const { left, bottom, width } = anchorEl.getBoundingClientRect();
	showViewMenu(view, menu, () => menu.showAtPosition({ x: left, y: bottom, width, overlap: true }, anchorEl.doc));
}

/** Adds "Sort…" to a list menu; picking it opens the sort menu once the parent menu hides. */
export function addSortMenuItem(view: PrinceListView, menu: Menu): void {
	const file = view.file;
	menu.addItem((item) =>
		item
			.setTitle('Sort…')
			.setIcon(SORT_ICON)
			.setChecked(view.sortBy !== 'none')
			.onClick(() => {
				onMenuHide(menu, () => {
					if (view.viewClosed || view.file !== file) return;
					const anchor =
						view.filterField?.rowEl.querySelector<HTMLElement>(`.${SORT_TOGGLE_CLASS}`)
						?? view.listTitleEl
						?? view.contentEl;
					openSortMenu(view, anchor);
				});
			}),
	);
}
