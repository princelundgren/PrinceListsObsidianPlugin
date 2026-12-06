// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';

const { closeTagField, closeTextEditor, escapeTagField } = vi.hoisted(() => ({ closeTagField: vi.fn(), closeTextEditor: vi.fn(), escapeTagField: vi.fn() }));
vi.mock('obsidian', () => ({ Keymap: { isModifier: () => false } }));
vi.mock('../../src/view/add-button', () => ({}));
vi.mock('../../src/view/card', () => ({ CARD_TITLE_CLASS: 'princelists-card-title', closeCard: () => {} }));
vi.mock('../../src/view/card-repeat', () => ({ isInRepeatPopover: () => false }));
vi.mock('../../src/view/card-tags', () => ({ closeTagField, escapeTagField }));
vi.mock('../../src/view/card-when', () => ({ WHEN_INPUT_CLASS: 'princelists-when-input' }));
vi.mock('../../src/view/date-selector', () => ({ dateSelectorFocusOut: () => {}, isInDateSelector: () => false }));
vi.mock('../../src/view/fields', () => ({ TITLE_CLASS: 'princelists-title' }));
vi.mock('../../src/view/filter', () => ({}));
vi.mock('../../src/view/field-undo', () => ({}));
vi.mock('../../src/view/heading-field', () => ({ HEADING_FIELD_CLASS: 'princelists-heading-field' }));
vi.mock('../../src/view/keyboard-nav', () => ({ handleRowKeyDown: () => false }));
vi.mock('../../src/view/notes-blocks', () => ({ eventInDrawnListBlock: () => false }));
vi.mock('../../src/view/row-focus', () => ({ fallbackIndexForLine: () => 0, focusRowOrFallback: () => {}, NAV_ROW_SELECTOR: '', syncRovingTabIndex: () => {} }));
vi.mock('../../src/view/text-editor', () => ({ closeTextEditor }));

const { onFocusOut, onKeyDown } = await import('../../src/view/field-events');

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

describe("focus leaving the card's tag field", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		closeTagField.mockClear();
		document.body.replaceChildren();
	});

	// The field's input inside its element, beside a control that isn't the field's.
	function openField() {
		const el = document.body.appendChild(document.createElement('div'));
		const input = el.appendChild(document.createElement('input'));
		const icon = el.appendChild(document.createElement('span'));
		const outside = document.body.appendChild(document.createElement('button'));
		const view = { tagField: { el, input }, card: null, contentEl: document.body } as unknown as PrinceListView;
		return { view, input, icon, outside };
	}

	function focusOut(view: PrinceListView, from: HTMLElement, to: HTMLElement | null, windowHasFocus: boolean) {
		vi.spyOn(document, 'hasFocus').mockReturnValue(windowHasFocus);
		const evt = new FocusEvent('focusout', { bubbles: true, relatedTarget: to });
		from.dispatchEvent(evt);
		onFocusOut(view, evt);
	}

	test('closes it when focus goes elsewhere in the window', () => {
		const { view, input, outside } = openField();
		focusOut(view, input, outside, true);
		expect(closeTagField).toHaveBeenCalledWith(view);
	});

	test('keeps it open when focus moves within it', () => {
		const { view, input, icon } = openField();
		focusOut(view, input, icon, true);
		expect(closeTagField).not.toHaveBeenCalled();
	});

	test('keeps it open when the window loses focus, as for another app', () => {
		const { view, input } = openField();
		focusOut(view, input, null, false);
		expect(closeTagField).not.toHaveBeenCalled();
	});
});
