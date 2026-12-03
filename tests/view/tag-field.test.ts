// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';

const icons: { el: HTMLElement; icon: string }[] = [];
vi.mock('obsidian', () => ({
	setIcon: (el: HTMLElement, icon: string) => icons.push({ el, icon }),
	AbstractInputSuggest: class { scope = { register: () => {} }; },
}));
vi.mock('../../src/view/undo', () => ({ undoKey: () => {}, redoKey: () => {} }));

const { buildTagField } = await import('../../src/view/tag-field');
const { TagSuggest } = await import('../../src/view/tag-suggest');

// Obsidian's DOM helpers, which jsdom lacks.
Object.assign(HTMLElement.prototype, {
	setAttr(this: HTMLElement, name: string, value: string) { this.setAttribute(name, value); },
	createEl(this: HTMLElement, tag: string, info: { cls?: string; type?: string; text?: string; attr?: Record<string, string> } = {}) {
		const el = this.appendChild(document.createElement(tag));
		if (info.cls) el.className = info.cls;
		if (info.type) el.setAttribute('type', info.type);
		if (info.text) el.textContent = info.text;
		for (const [name, value] of Object.entries(info.attr ?? {})) el.setAttribute(name, value);
		return el;
	},
	createDiv(this: HTMLElement & { createEl: (tag: string, info?: object) => HTMLElement }, info?: object) { return this.createEl('div', info); },
	createSpan(this: HTMLElement & { createEl: (tag: string, info?: object) => HTMLElement }, info?: object) { return this.createEl('span', info); },
});
// The field's hidden label is made with Obsidian's global createSpan.
vi.stubGlobal('createSpan', (info: { text?: string }) => {
	const span = document.createElement('span');
	span.textContent = info.text ?? '';
	return span;
});

describe('a tag field', () => {
	test('reads "Tags" until typed in, is named "Add tag", and shows the tag icon in it', () => {
		const { el, input } = buildTagField(document.body.appendChild(document.createElement('div')));
		expect(input.placeholder).toBe('Tags');
		const label = document.getElementById(input.getAttribute('aria-labelledby') ?? '');
		expect(label?.textContent).toBe('Add tag');
		expect(icons.filter(({ el: iconEl }) => el.contains(iconEl)).map(({ icon }) => icon)).toEqual(['tag']);
	});

	test.each([
		[{ tag: 'home', isNew: false }, '#home'],
		[{ tag: 'garden', isNew: true }, 'New tag: #garden'],
	])('shows each suggestion, %o included, as the tag icon then its text', (choice, text) => {
		const suggest = new TagSuggest({} as never, document.createElement('input'), { tagsToLeaveOut: () => [], choose: () => {} });
		const row = document.createElement('div');
		suggest.renderSuggestion(choice, row);
		const [icon, label] = Array.from(row.children);
		expect(icons.find(({ el }) => el === icon)?.icon).toBe('tag');
		expect(label?.textContent).toBe(text);
	});
});
