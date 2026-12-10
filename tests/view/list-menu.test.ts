// @vitest-environment jsdom
import './obsidian-dom';
import { describe, expect, test, vi } from 'vitest';
import type { Menu } from 'obsidian';
import { parseList } from '../../src/core/parse';
import { splitLines } from '../../src/core/lines';
import type { PrinceListView } from '../../src/view/list-view';
import { headingMenu, listMenu } from '../../src/view/section-menus';

vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Component: class {},
	FuzzySuggestModal: class {},
	ItemView: class {},
	MarkdownView: class {},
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
			'Share',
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

describe('headingMenu', () => {
	test('shows section move, clipboard, and duplicate entries and hides Move section to list… when alone', () => {
		const text = '## Backlog\n- [ ] Milk\n';
		const lines = splitLines(text);
		const model = parseList(lines, 0);
		const section = model.sections[1]!;
		const makeView = (otherLists: boolean) =>
			({
				app: {
					vault: {
						getMarkdownFiles: () =>
							otherLists
								? [{ path: 'A.md', basename: 'A' }, { path: 'B.md', basename: 'B' }]
								: [{ path: 'A.md', basename: 'A' }],
					},
					metadataCache: { getFileCache: () => ({ frontmatter: { princelists: true } }) },
				},
				file: { path: 'A.md', basename: 'A' },
				text,
				lines: () => lines,
				selection: new Set<number>(),
				collapsed: { lines: () => new Set<number>() },
				editing: { track: (line: number) => ({ line }), untrack: () => {} },
			}) as unknown as PrinceListView;

		const withOthers = fakeMenu();
		headingMenu(makeView(true), model, section, withOthers.menu);
		expect(withOthers.titles).toContain('Move section to list…');
		expect(withOthers.titles).toContain('Cut section');
		expect(withOthers.titles).toContain('Copy section');
		expect(withOthers.titles).toContain('Paste');
		expect(withOthers.titles).toContain('Duplicate section');

		const alone = fakeMenu();
		headingMenu(makeView(false), model, section, alone.menu);
		expect(alone.titles).not.toContain('Move section to list…');
		expect(alone.titles).toContain('Cut section');
		expect(alone.titles).toContain('Duplicate section');
	});
});
