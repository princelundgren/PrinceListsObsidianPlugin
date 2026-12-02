// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';

const { escapeTagField } = vi.hoisted(() => ({ escapeTagField: vi.fn() }));
vi.mock('../../src/view/card-repeat', () => ({ escapeRepeatPopover: () => {}, isInRepeatPopover: () => false }));
vi.mock('../../src/view/card-tags', () => ({ escapeTagField }));
vi.mock('../../src/view/card-when', () => ({ forgetPicker: () => {}, pickerShowed: () => false, WHEN_INPUT_CLASS: 'princelists-when-input' }));

const { registerPopoverPress } = await import('../../src/view/popover-press');

// The container holds the content, which holds the open card's tag field and a row outside it.
function openField() {
	const containerEl = document.body.appendChild(document.createElement('div'));
	const contentEl = containerEl.appendChild(document.createElement('div'));
	const field = contentEl.appendChild(document.createElement('div'));
	const row = contentEl.appendChild(document.createElement('div'));
	const view = {
		containerEl,
		contentEl,
		shownMenu: null,
		tagField: { el: field },
		card: null,
		swallowNextClick: false,
		registerDomEvent: (el: HTMLElement, type: string, listener: EventListener, options?: AddEventListenerOptions) => el.addEventListener(type, listener, options),
	} as unknown as PrinceListView;
	registerPopoverPress(view);
	return { view, field, row };
}

function press(target: HTMLElement): PointerEvent {
	const evt = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, isPrimary: true, button: 0 });
	target.dispatchEvent(evt);
	return evt;
}

describe("a press while the card's tag field is open", () => {
	beforeEach(() => {
		document.body.replaceChildren();
		escapeTagField.mockClear();
	});

	test('in the list outside the field closes the field and holds back the click', () => {
		const { view, row } = openField();
		press(row);
		expect(escapeTagField).toHaveBeenCalledWith(view);
		expect(view.swallowNextClick).toBe(true);
	});

	test('in the field leaves it open', () => {
		const { view, field } = openField();
		press(field);
		expect(escapeTagField).not.toHaveBeenCalled();
		expect(view.swallowNextClick).toBe(false);
	});
});
