// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { listInheritedTags } from '../../src/core/display';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import { NO_LIT_TAGS } from '../../src/core/tags';
import type { PrinceListView } from '../../src/view/list-view';
import type { FieldPlace } from '../../src/view/render-list';
import './obsidian-dom';

// The renderer draws the Markdown as one paragraph once the test lets it resolve. Find's search
// matches each word's first place, as Obsidian's does for a one-word query.
const { renders } = vi.hoisted(() => ({ renders: [] as { markdown: string; done: () => void }[] }));
vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Component: class {},
	Modal: class {},
	Keymap: {},
	Menu: class {},
	Notice: class {},
	Platform: { isDesktop: true },
	SearchComponent: class {},
	MarkdownRenderer: {
		render: (_app: unknown, markdown: string, el: HTMLElement) =>
			new Promise<void>((resolve) => renders.push({ markdown, done: () => (el.createEl('p', { text: markdown }), resolve()) })),
	},
	prepareSimpleSearch: (query: string) => (text: string) => {
		const at = text.toLowerCase().indexOf(query.toLowerCase());
		return at < 0 ? null : { score: 0, matches: [[at, at + query.length]] };
	},
	setIcon: () => {},
	setTooltip: () => {},
}));
vi.mock('../../src/view/collapse', () => ({ addCollapseArrow: () => {} }));

const { FIND_HIGHLIGHT, FindPaint } = await import('../../src/view/find-highlight');
const { paintFind, paintRendered } = await import('../../src/view/list-find');
const { drawnRows, renderList, TEXT_CLASS } = await import('../../src/view/render-list');
const { shownRows } = await import('../../src/view/move');

class FakeHighlight extends Set<AbstractRange> {}
const css = window.CSS as { highlights?: Map<string, FakeHighlight> };
const colored = () => [...(css.highlights?.get(FIND_HIGHLIGHT) ?? [])].map((range) => (range as Range).toString());

beforeEach(() => {
	css.highlights = new Map();
	(window as unknown as { Highlight: typeof FakeHighlight }).Highlight = FakeHighlight;
});
afterEach(() => {
	renders.length = 0;
	document.body.replaceChildren();
	delete css.highlights;
});

// A list view that draws into its sizer, with Find set to `filter`.
function viewOf(filter: string | null) {
	const listSizerEl = document.body.createDiv();
	const view = {
		app: {},
		sourcePath: 'List.md',
		selected: null,
		editing: { textRange: () => null },
		showArchived: false,
		starredOnly: false,
		litTags: NO_LIT_TAGS,
		archiveDelay: { ms: 0 },
		filter,
		collapsed: { lines: () => new Set<number>() },
		overdueStyle: () => 'none',
		addChild: <T>(child: T) => child,
		markdownRendered: (el: HTMLElement) => paintRendered(view as unknown as PrinceListView, el),
		listSizerEl,
		findPaint: new FindPaint(),
		viewClosed: false,
		card: null,
	};
	return view as unknown as PrinceListView;
}

function draw(view: PrinceListView, text: string, field: FieldPlace | null = null) {
	const lines = splitLines(text);
	const model = parseList(lines, 0);
	const inherited = listInheritedTags(lines, model, []);
	Object.assign(view, { parse: () => ({ lines, model, inherited }) });
	const drawn = drawnRows(view.listSizerEl);
	const fresh = createDiv();
	renderList(view, fresh, lines, model, null, new Map(), null, field, drawn);
	view.listSizerEl.replaceChildren(...Array.from(fresh.childNodes));
}

describe('drawing a text', () => {
	test('renders the paragraph as Markdown on its own line, not as gray content', () => {
		const view = viewOf(null);
		draw(view, '## H\nIntro\n');
		const texts = view.listSizerEl.querySelectorAll(`.${TEXT_CLASS}`);
		expect([...texts].map((el) => el.getAttribute('data-princelists-line'))).toEqual(['1']);
		expect(renders.map(({ markdown }) => markdown)).toEqual(['Intro']);
		expect(view.listSizerEl.querySelector('.princelists-untouched')).toBeNull();
	});

	test("colors Find's match in the text once it's rendered", async () => {
		const view = viewOf('intro');
		draw(view, '## H\nIntro\n');
		renders[0]?.done();
		await Promise.resolve();
		expect(colored()).toEqual(['Intro']);
	});

	test("colors Find's match in a text already rendered when Find changes", async () => {
		const view = viewOf(null);
		draw(view, '## H\nIntro\n');
		renders[0]?.done();
		await Promise.resolve();
		view.filter = 'intro';
		paintFind(view);
		expect(colored()).toEqual(['Intro']);
	});

	test('keeps a drawn text when a redraw moves its line, so it is not rendered again', () => {
		const view = viewOf(null);
		draw(view, '## H\nIntro\n');
		const before = view.listSizerEl.querySelector(`.${TEXT_CLASS}`);
		draw(view, '## G\n## H\nIntro\n');
		const after = view.listSizerEl.querySelector(`.${TEXT_CLASS}`);
		expect(after).toBe(before);
		expect(after?.getAttribute('data-princelists-line')).toBe('2');
		expect(renders).toHaveLength(1);
	});

	test("a new text's editor waiting on a heading's line goes before the heading, which still shows", () => {
		const view = viewOf(null);
		const editor = createDiv();
		draw(view, '## A\nIntro\n## B\n', { el: editor, line: 2, replaces: false });
		const heading = view.listSizerEl.querySelector('[data-princelists-line="2"]');
		expect(heading?.textContent).toContain('B');
		expect(editor.nextElementSibling).toBe(heading);
	});

	test('renders without native HTML5 draggable so pointer drag handles it as a row', () => {
		const view = viewOf(null);
		draw(view, '## H\nIntro\n');
		expect(view.listSizerEl.querySelector<HTMLElement>(`.${TEXT_CLASS}`)?.draggable).toBe(false);
	});

	test('is a text among the rows a drag aims between', () => {
		const view = viewOf(null);
		draw(view, '## H\nIntro\n');
		expect(shownRows(view.listSizerEl)).toEqual([
			{ line: 0, kind: 'heading' },
			{ line: 1, kind: 'text' },
		]);
	});

	test('keeps an open card at its sorted item position without duplicating the item', () => {
		const view = viewOf('');
		view.sortBy = 'alpha';
		const text = '## H\n- [ ] Zebra\n- [ ] Apple\n';
		const lines = splitLines(text);
		const model = parseList(lines, 0);
		const inherited = listInheritedTags(lines, model, []);
		Object.assign(view, { selected: 1, parse: () => ({ lines, model, inherited }) });
		const cardEl = document.createElement('li');
		cardEl.className = 'princelists-item princelists-card';
		cardEl.setAttribute('data-princelists-line', '1');
		const fresh = createDiv();
		renderList(view, fresh, lines, model, { el: cardEl, line: 1, replaces: true }, new Map(), null, null, drawnRows(view.listSizerEl));
		const items = [...fresh.querySelectorAll('li')];
		expect(items).toHaveLength(2);
		expect(items[0]?.getAttribute('data-princelists-line')).toBe('2');
		expect(items[1]).toBe(cardEl);
	});
});
