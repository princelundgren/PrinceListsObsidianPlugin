// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ListEditing } from '../../src/core/editing';
import { splitLines } from '../../src/core/lines';
import type { PrinceListView } from '../../src/view/list-view';

// Each menu built records its entries' titles, separators as '---', and their clicks; a notice records
// its message. A write lands at once, as the view's queue would run it.
const { menus, notices, opened } = vi.hoisted(() => ({
	menus: [] as { titles: string[]; clicks: Map<string, () => void> }[],
	notices: [] as string[],
	opened: [] as unknown[],
}));
vi.mock('obsidian', () => ({
	Menu: class {
		titles: string[] = [];
		clicks = new Map<string, () => void>();
		constructor() {
			menus.push(this);
		}
		addItem(build: (entry: unknown) => void) {
			let title = '';
			const entry = {
				setTitle: (text: string) => ((title = text), this.titles.push(text), entry),
				setIcon: () => entry,
				setChecked: () => entry,
				setSection: () => entry,
				onClick: (click: () => void) => (this.clicks.set(title, click), entry),
			};
			build(entry);
			return this;
		}
		addSeparator() {
			this.titles.push('---');
			return this;
		}
		onHide() {}
		showAtMouseEvent() {}
	},
	Notice: class {
		containerEl = document.createElement('div');
		constructor(message: string) {
			notices.push(message);
		}
	},
	Platform: { isMobile: false, isPhone: false },
}));
vi.mock('../../src/view/text-editor', () => ({ TEXT_ICON: 'pilcrow', openNewText: (_view: unknown, place: unknown) => opened.push(place) }));
vi.mock('../../src/view/write', () => ({
	CHANGED_ELSEWHERE_NOTICE: 'changed',
	SAVE_FAILED_NOTICE: 'failed',
	enqueueAt: (_view: unknown, line: number, run: (pending: { line: number }) => Promise<void>) => void run({ line }),
	writePlanned: (view: { editing: ListEditing }, plan: (text: string) => { next: string } | null) => {
		const planned = plan(view.editing.text);
		if (planned) view.editing.text = planned.next;
		return Promise.resolve(planned);
	},
	writeAction: () => Promise.resolve('written'),
}));
vi.mock('../../src/view/notes-editor', () => ({ NOTES_CODEMIRROR_CLASS: 'princelists-notes-codemirror' }));
vi.mock('../../src/view/fields', () => ({ NOTE_CLASS: 'princelists-list-note' }));
vi.mock('../../src/view/card', () => ({ CARD_CLASS: 'princelists-card', closeCard: () => {}, isNewEmptyItem: () => false }));
vi.mock('../../src/view/item-quick-menu', () => ({ itemQuickMenu: () => {} }));
vi.mock('../../src/view/selection-menu', () => ({ addGroupEntries: () => {}, duplicateItems: () => {} }));
vi.mock('../../src/view/add-button', () => ({ addItem: () => {}, followPlace: () => null }));
vi.mock('../../src/view/heading-field', () => ({ addHeading: () => {}, openHeadingField: () => {} }));
vi.mock('../../src/view/heading-tags', () => ({ openHeadingTags: () => {} }));
vi.mock('../../src/view/list-tags', () => ({ openListTags: () => {} }));
vi.mock('../../src/view/filter', () => ({ addStarredOnlyItem: () => {}, toggleStarredOnly: () => {} }));
vi.mock('../../src/view/select', () => ({ SELECTED_CLASS: 'princelists-selected', selectRow: () => {} }));
vi.mock('../../src/obsidian/open-schedule', () => ({ openSchedule: () => {} }));
vi.mock('../../src/obsidian/switch', () => ({ editInMarkdown: () => {} }));
// Obsidian's frontmatter parser, which the marker's helpers call: the content starts after the closing ---.
vi.mock('../../src/obsidian/marker', () => ({
	contentStartLine: (text: string) => {
		const lines = text.split('\n');
		return lines[0] === '---' ? lines.indexOf('---', 1) + 1 : 0;
	},
	isListText: () => true,
}));

const { cancelHoldMenu, showContextMenu } = await import('../../src/view/menus');
const { contentStartLine } = await import('../../src/obsidian/marker');
const { parseList } = await import('../../src/core/parse');

const LIST = '---\nprincelists: true\n---\n# H\n- [ ] a\n\nSep\n\n- [ ] b\n';

// The view on LIST, with its rows drawn as the list draws them: the line on each.
function setUp() {
	const editing = new ListEditing((text) => contentStartLine(text));
	editing.text = LIST;
	const contentEl = document.body.appendChild(document.createElement('div'));
	const row = (cls: string, line: number) => {
		const el = contentEl.appendChild(document.createElement('div'));
		el.classList.add(cls);
		el.setAttribute('data-princelists-line', String(line));
		return el;
	};
	const view = {
		app: {},
		contentEl,
		editing,
		text: LIST,
		file: {},
		viewClosed: false,
		selection: { linesWith: () => false, has: () => false },
		collapsed: { lines: () => new Set<number>() },
		lines: () => splitLines(editing.text),
		parse: () => ({ ...parseOf(editing.text) }),
		render: () => {},
		enqueue: (run: () => void) => run(),
	} as unknown as PrinceListView;
	return { view, heading: row('princelists-heading', 3), item: row('princelists-item', 4), text: row('princelists-text', 6) };
}

const parseOf = (text: string) => {
	const lines = splitLines(text);
	return { lines, model: parseList(lines, contentStartLine(text)) };
};

function rightClick(view: PrinceListView, target: HTMLElement) {
	showContextMenu(view, new MouseEvent('contextmenu'), target);
	const menu = menus.pop();
	if (!menu) throw new Error('no menu shown');
	return menu;
}

beforeEach(() => {
	menus.length = 0;
	notices.length = 0;
	opened.length = 0;
});

describe('New text', () => {
	test('an item\'s menu has New text below right after New item below, adding the text after it', () => {
		const { view, item } = setUp();
		const menu = rightClick(view, item);
		expect(menu.titles.slice(menu.titles.indexOf('New item below'), menu.titles.indexOf('New item below') + 2)).toEqual(['New item below', 'New text below']);
		menu.clicks.get('New text below')?.();
		expect(opened).toEqual([{ afterItem: 4 }]);
	});

	test('a heading\'s menu has New text right after New item, adding the text under the heading', () => {
		const { view, heading } = setUp();
		const menu = rightClick(view, heading);
		expect(menu.titles.slice(menu.titles.indexOf('New item'), menu.titles.indexOf('New item') + 2)).toEqual(['New item', 'New text']);
		menu.clicks.get('New text')?.();
		expect(opened).toEqual([{ underHeading: 3 }]);
	});
});

describe('Delete text', () => {
	test('a right-click on a text shows Delete text', () => {
		const { view, text } = setUp();
		expect(rightClick(view, text).titles).toEqual(['Delete text']);
	});

	test('deletes the text with its empty lines, and offers Undo with "Text deleted."', async () => {
		const { view, text } = setUp();
		rightClick(view, text).clicks.get('Delete text')?.();
		await vi.waitFor(() => expect(notices).toEqual(['Text deleted.']));
		expect(view.editing.text).toBe('---\nprincelists: true\n---\n# H\n- [ ] a\n- [ ] b\n');
	});
});

describe('a hold on a text', () => {
	test('opens no menu, as a hold on a row does, so it can lift the text', () => {
		const { view, text } = setUp();
		const hold = new MouseEvent('contextmenu', { cancelable: true });
		cancelHoldMenu(view, hold, text);
		expect(hold.defaultPrevented).toBe(true);
		expect(view.swallowNextClick).toBe(true);
	});
});
