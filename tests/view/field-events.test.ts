// @vitest-environment jsdom
import './obsidian-dom';
import { expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';

const { closeTextEditor, escapeTagField } = vi.hoisted(() => ({ closeTextEditor: vi.fn(), escapeTagField: vi.fn() }));
vi.mock('obsidian', () => ({ Keymap: { isModifier: () => false } }));
vi.mock('../../src/view/add-button', () => ({}));
vi.mock('../../src/view/card', () => ({ CARD_TITLE_CLASS: 'princelists-card-title', closeCard: () => {} }));
vi.mock('../../src/view/card-repeat', () => ({ isInRepeatPopover: () => false }));
vi.mock('../../src/view/card-tags', () => ({ escapeTagField }));
vi.mock('../../src/view/card-when', () => ({ WHEN_INPUT_CLASS: 'princelists-when-input' }));
vi.mock('../../src/view/fields', () => ({ TITLE_CLASS: 'princelists-title' }));
vi.mock('../../src/view/filter', () => ({}));
vi.mock('../../src/view/field-undo', () => ({}));
vi.mock('../../src/view/heading-field', () => ({ HEADING_FIELD_CLASS: 'princelists-heading-field' }));
vi.mock('../../src/view/notes-blocks', () => ({ eventInDrawnListBlock: () => false }));
vi.mock('../../src/view/text-editor', () => ({ closeTextEditor }));

const { onKeyDown } = await import('../../src/view/field-events');

test('Escape in a text\'s editor closes it, as it closes a card', () => {
	const el = document.body.appendChild(document.createElement('div'));
	const content = el.appendChild(document.createElement('div'));
	const view = { textEditor: { el }, card: null, filterField: null, tagField: null } as unknown as PrinceListView;
	const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
	content.dispatchEvent(escape);
	onKeyDown(view, escape);
	expect(closeTextEditor).toHaveBeenCalledWith(view, null);
	expect(escape.defaultPrevented).toBe(true);
});

test('Escape in the card\'s tag field closes the field, not the card', () => {
	const input = document.body.appendChild(document.createElement('input'));
	const view = { tagField: { input }, textEditor: null, card: { el: document.body }, filterField: null } as unknown as PrinceListView;
	const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
	input.dispatchEvent(escape);
	onKeyDown(view, escape);
	expect(escapeTagField).toHaveBeenCalledWith(view);
	expect(escape.defaultPrevented).toBe(true);
});
