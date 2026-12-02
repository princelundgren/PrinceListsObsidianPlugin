// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';
import './obsidian-dom';

// A button component that draws a plain button, which is all a read-only form builds.
vi.mock('obsidian', () => ({
	ButtonComponent: class {
		readonly buttonEl: HTMLButtonElement;
		constructor(parent: HTMLElement) {
			this.buttonEl = parent.createEl('button');
		}
		setButtonText(text: string): this {
			this.buttonEl.textContent = text;
			return this;
		}
	},
	DropdownComponent: class {},
	TextComponent: class {},
	getLanguage: () => 'en',
}));

const { buildRepeatForm, REMOVE_CLASS } = await import('../../src/view/repeat-form');

test('a repeating line gets a Clear button, the one that removes the repeat', () => {
	const el = document.body.createDiv();

	buildRepeatForm(el, '- [ ] a 🔁 every weekday', 'read-only');

	expect(el.querySelector(`.${REMOVE_CLASS}`)?.textContent).toBe('Clear');
});

test('a line that doesn\'t repeat gets no Clear', () => {
	const el = document.body.createDiv();

	buildRepeatForm(el, '- [ ] a', 'read-only');

	expect(el.querySelector(`.${REMOVE_CLASS}`)).toBeNull();
});
