// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';

const { chosen, closedSuggests, edits, platform, openTagSheet } = vi.hoisted(() => ({
	platform: { isMobile: false },
	openTagSheet: vi.fn<(view: unknown, restoreFocus: () => void) => void>(),
	chosen: [] as ((tag: string) => void)[],
	closedSuggests: { count: 0 },
	edits: [] as [number, (text: string) => string][],
}));
vi.mock('obsidian', () => ({ setIcon: () => {}, Platform: platform }));
vi.mock('../../src/view/card-tag-sheet', () => ({ openTagSheet }));
vi.mock('../../src/view/tag-suggest', () => ({
	TagSuggest: class {
		constructor(_view: unknown, _input: unknown, target: { choose: (tag: string) => void }) { chosen.push(target.choose); }
		close() { closedSuggests.count++; }
	},
}));
vi.mock('../../src/view/line-edit', () => ({ queueLineEdit: (_view: unknown, line: number, edit: (text: string) => string) => edits.push([line, edit]) }));
vi.mock('../../src/view/card-float', () => ({ floatCardPopover: () => {} }));

const { buildCardTags, buildTagButton, closeTagField, escapeTagField, openTagField, showCardTags } = await import('../../src/view/card-tags');

// Obsidian gives every node `doc`, and elements its DOM helpers; jsdom has none.
Object.defineProperty(Node.prototype, 'doc', { configurable: true, get(this: Node) { return this.ownerDocument; } });
Object.assign(HTMLElement.prototype, {
	addClass(this: HTMLElement, cls: string) { this.classList.add(cls); },
	setAttr(this: HTMLElement, name: string, value: string) { this.setAttribute(name, value); },
	empty(this: HTMLElement) { this.replaceChildren(); },
	hide(this: HTMLElement) { this.style.display = 'none'; },
	show(this: HTMLElement) { this.style.display = ''; },
	toggle(this: HTMLElement, show: boolean) { this.style.display = show ? '' : 'none'; },
	createEl(this: HTMLElement, tag: string, info: { cls?: string; type?: string; attr?: Record<string, string> } = {}) {
		const el = this.appendChild(document.createElement(tag));
		if (info.cls) el.className = info.cls;
		if (info.type) el.setAttribute('type', info.type);
		for (const [name, value] of Object.entries(info.attr ?? {})) el.setAttribute(name, value);
		return el;
	},
	createDiv(this: HTMLElement & { createEl: (tag: string, info?: object) => HTMLElement }, info?: object) { return this.createEl('div', info); },
	createSpan(this: HTMLElement & { createEl: (tag: string, info?: object) => HTMLElement }, info?: object) { return this.createEl('span', info); },
});
// The field's hidden label is made with Obsidian's global createSpan.
vi.stubGlobal('createSpan', (info: { cls?: string; text?: string }) => {
	const span = document.createElement('span');
	if (info.cls) span.className = info.cls;
	if (info.text) span.textContent = info.text;
	return span;
});

function openCard() {
	const card = document.body.appendChild(document.createElement('li'));
	const tools = card.appendChild(document.createElement('div'));
	tools.className = 'princelists-card-tools';
	buildCardTags(tools);
	const line = tools.firstElementChild as HTMLElement;
	const buttons = tools.appendChild(document.createElement('div'));
	buildTagButton(buttons);
	const button = buttons.firstElementChild as HTMLElement;
	const view = { card: { el: card }, selected: 0, tagField: null } as unknown as PrinceListView;
	return { view, line, button };
}

afterEach(() => {
	document.body.replaceChildren();
	platform.isMobile = false;
	openTagSheet.mockClear();
});

describe("the card's tag field", () => {
	// In the tag line, so it moves with the item's tags while the buttons keep the last line.
	test('opens after the tags in their line, shown with no tag, hides the button and takes focus', () => {
		const { view, line, button } = openCard();
		openTagField(view);
		expect(view.tagField?.el.parentElement).toBe(line);
		expect(view.tagField?.el.previousElementSibling?.className).toBe('princelists-card-tags');
		expect(line.style.display).toBe('');
		expect(button.style.display).toBe('none');
		expect(document.activeElement).toBe(view.tagField?.input);
	});

	test('closes with the tag button back and focused, and its line hidden again with no tag', () => {
		const { view, line, button } = openCard();
		openTagField(view);
		const el = view.tagField?.el;
		escapeTagField(view);
		expect(el?.isConnected).toBe(false);
		expect(line.style.display).toBe('none');
		expect(view.tagField).toBeNull();
		expect(button.style.display).toBe('');
		expect(document.activeElement).toBe(button);
	});

	test('shows its line while the item has a tag or the field is open, and hides it with neither', () => {
		const { view, line } = openCard();
		const card = (view.card as { el: HTMLElement }).el;
		showCardTags(card, ['pantry']);
		expect(line.style.display).toBe('');
		showCardTags(card, []);
		expect(line.style.display).toBe('none');
		openTagField(view);
		showCardTags(card, []);
		expect(line.style.display).toBe('');
	});

	test('a pick adds the tag to the card\'s item, closes the field and focuses the tag button', () => {
		const { view, button } = openCard();
		openTagField(view);
		chosen[chosen.length - 1]?.('pantry');
		expect(edits.map(([line, edit]) => [line, edit('- [ ] Milk')])).toEqual([[0, '- [ ] Milk #pantry']]);
		expect(view.tagField).toBeNull();
		expect(document.activeElement).toBe(button);
	});

	test('on desktop it opens no sheet', () => {
		const { view } = openCard();
		openTagField(view);
		expect(openTagSheet).not.toHaveBeenCalled();
	});

	// The card ends with view.card already null, and the suggestions sit outside the view.
	test('goes with its suggestions once the card has ended', () => {
		const { view } = openCard();
		openTagField(view);
		const el = view.tagField?.el;
		const closedBefore = closedSuggests.count;
		(view as { card: unknown }).card = null;
		closeTagField(view);
		expect(el?.isConnected).toBe(false);
		expect(view.tagField).toBeNull();
		expect(closedSuggests.count).toBe(closedBefore + 1);
	});
});

describe("the card's tag button on a phone or tablet", () => {
	test('opens the tag sheet, not the field, and the sheet closing sends focus to the button', () => {
		platform.isMobile = true;
		const { view, button } = openCard();
		openTagField(view);
		expect(view.tagField).toBeNull();
		expect(openTagSheet).toHaveBeenCalledOnce();
		openTagSheet.mock.calls[0]?.[1]();
		expect(document.activeElement).toBe(button);
	});
});
