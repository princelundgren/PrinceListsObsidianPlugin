// @vitest-environment jsdom
import './obsidian-dom';
import { describe, expect, test, vi } from 'vitest';
import type { Menu } from 'obsidian';
import { parseList } from '../../src/core/parse';
import { splitLines } from '../../src/core/lines';
import type { PrinceListView } from '../../src/view/list-view';
import { listMenu } from '../../src/view/section-menus';

vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Component: class {},
	ItemView: class {},
	Menu: class {},
	Modal: class {},
	Notice: class {},
	Platform: { isMobile: false, isPhone: false },
	TextFileView: class {},
	getFrontMatterInfo: () => ({ exists: false, from: 0, to: 0, contentStart: 0 }),
}));

function fakeMenu() {
	const titles: string[] = [];
	const menu = {
		addItem(build: (entry: unknown) => void) {
			const entry = {
				setTitle: (text: string) => (titles.push(text), entry),
				setIcon: () => entry,
				setChecked: () => entry,
				onClick: () => entry,
			};
			build(entry);
			return menu;
		},
		addSeparator() {
			titles.push('---');
			return menu;
		},
		onHide() {},
	};
	return { menu: menu as unknown as Menu, titles };
}

describe('listMenu', () => {
	test('places Edit in Markdown at the bottom after a separator', () => {
		const text = '## Backlog\n- [ ] Milk\n';
		const lines = splitLines(text);
		const model = parseList(lines, 0);
		const section = model.sections[1];
		expect(section).toBeDefined();
		if (!section) return;
		const view = {
			text,
			lines: () => lines,
			showArchived: false,
			starredOnly: false,
			collapsed: { lines: () => new Set<number>() },
			editing: { track: (line: number) => ({ line }), untrack: () => {} },
		} as unknown as PrinceListView;

		const { menu, titles } = fakeMenu();
		listMenu(view, model, section, menu);

		expect(titles).toEqual([
			'New item',
			'New text',
			'New heading',
			'Paste',
			'Tag list…',
			'Show archived items',
			'Show starred only',
			'Sort…',
			'---',
			'Collapse all headings',
			'---',
			'Open schedule',
			'---',
			'Edit in Markdown',
		]);
	});
});
