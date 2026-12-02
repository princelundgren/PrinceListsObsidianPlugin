// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Reminder } from '../../src/core/reminder';
import type { Card } from '../../src/view/card';
import type { PrinceListView } from '../../src/view/list-view';

const { landing } = vi.hoisted(() => ({
	landing: { write: (_change: (line: string) => string, _afterWrite?: () => void): void => undefined },
}));

vi.mock('obsidian', () => ({
	ButtonComponent: class {
		readonly buttonEl: HTMLElement;
		constructor(containerEl: HTMLElement) {
			this.buttonEl = containerEl.createEl('button');
		}
		setButtonText(text: string): this {
			this.buttonEl.textContent = text;
			return this;
		}
	},
	Modal: class {},
	Platform: { isMobile: false, isDesktopApp: false },
	getLanguage: () => 'en',
	setIcon: () => undefined,
}));
vi.mock('../../src/view/card-tools', () => ({ CARD_TOOLS_CLASS: 'princelists-card-tools', placeCardPopover: () => undefined }));
// Each write lands at once, through `landing`, which the test points at its line.
vi.mock('../../src/view/line-edit', async () => {
	const { removeWhen } = await import('../../src/core/repeat-line');
	return {
		queueLineEdit: (_view: unknown, _line: number, change: (line: string) => string, afterWrite?: () => void) => landing.write(change, afterWrite),
		queueRemoveWhen: (_view: unknown, _line: number, afterWrite?: () => void) => landing.write((text) => removeWhen(text).line, afterWrite),
	};
});

// What Obsidian adds to the DOM and these modules use; jsdom has none of it.
interface ElementOptions {
	cls?: string | string[];
	text?: string;
	type?: string;
	attr?: Record<string, string | number>;
}
function createEl(this: HTMLElement, tag: string, options: ElementOptions = {}): HTMLElement {
	const el = this.ownerDocument.createElement(tag);
	if (options.cls) el.classList.add(...[options.cls].flat());
	if (options.text) el.textContent = options.text;
	if (options.type) el.setAttribute('type', options.type);
	for (const [name, value] of Object.entries(options.attr ?? {})) el.setAttribute(name, String(value));
	this.appendChild(el);
	return el;
}
Object.assign(HTMLElement.prototype, {
	createEl,
	createDiv(this: HTMLElement, options?: ElementOptions) {
		return createEl.call(this, 'div', options);
	},
	createSpan(this: HTMLElement, options?: ElementOptions) {
		return createEl.call(this, 'span', options);
	},
	setAttr(this: HTMLElement, name: string, value: string) {
		this.setAttribute(name, value);
	},
	setText(this: HTMLElement, text: string) {
		this.textContent = text;
	},
	addClass(this: HTMLElement, cls: string) {
		this.classList.add(cls);
	},
	toggleClass(this: HTMLElement, cls: string, value: boolean) {
		this.classList.toggle(cls, value);
	},
	empty(this: HTMLElement) {
		this.replaceChildren();
	},
	toggle(this: HTMLElement, show: boolean) {
		this.style.display = show ? '' : 'none';
	},
	isShown(this: HTMLElement) {
		return this.isConnected && this.closest('[style*="display: none"]') === null;
	},
});
Object.defineProperty(Node.prototype, 'doc', { configurable: true, get(this: Node) { return this.ownerDocument; } });
Object.assign(Node.prototype, {
	instanceOf(this: Node, type: new () => unknown) {
		return this instanceof type;
	},
});

const { dateSelectorChange, dateSelectorClick, dateSelectorFocusOut, openDateSelector, refreshDateSelector } = await import('../../src/view/date-selector');
const { buildWhenButton, showWhen } = await import('../../src/view/card-when');

afterEach(() => {
	document.body.replaceChildren();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

// A card holding `text`, whose writes change it, then redraw the card's selector, then run the write's
// own follow-up, in the order the view's line edits do.
function cardOn(text: string): { view: PrinceListView; line: () => string } {
	const cardEl = document.body.createEl('li');
	cardEl.createDiv({ cls: 'princelists-card-tools' });
	const view = {
		card: { el: cardEl },
		selected: 0,
		datePopover: null,
		lines: () => [{ text }],
		overdueLook: { style: { defaultReminderTime: '09:00' } },
	} as unknown as PrinceListView;
	landing.write = (change, afterWrite) => {
		text = change(text);
		refreshDateSelector(view);
		afterWrite?.();
	};
	return { view, line: () => text };
}

test('Remove date empties the date input, which then has focus', () => {
	const { view, line } = cardOn('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04');
	openDateSelector(view);
	const day = document.querySelector<HTMLInputElement>('input[type="date"]');
	const removeDate = document.querySelector<HTMLElement>('.princelists-remove-date');
	if (!day || !removeDate) throw new Error('The date selector has no date input or Remove date.');
	expect(day.value).toBe('2026-12-04');

	// A click gives the button focus first, as Chromium does.
	removeDate.focus();
	dateSelectorClick(view, removeDate);

	expect(line()).toBe('- [ ] a');
	expect(day.value).toBe('');
	expect(removeDate.isShown()).toBe(false);
	expect(document.activeElement).toBe(day);
});

// Focus would scroll the list to the date before the popover is placed, while it still hangs in the card.
test('focuses the date without scrolling the list', () => {
	const focus = vi.spyOn(HTMLElement.prototype, 'focus');
	openDateSelector(cardOn('- [ ] a ⏳ 2026-12-04').view);
	expect(focus.mock.contexts).toEqual([document.querySelector('input[type="date"]')]);
	expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
});

test('is a dialog named "Date" with no title of its own', () => {
	openDateSelector(cardOn('- [ ] a ⏳ 2026-12-04').view);
	const popover = document.querySelector('.princelists-date-popover');
	expect(popover?.getAttribute('role')).toBe('dialog');
	expect(popover?.getAttribute('aria-label')).toBe('Date');
	expect(popover?.firstElementChild?.textContent).not.toBe('Date');
});

describe('focus leaving the date selector', () => {
	const open = (text: string) => {
		const card = cardOn(text);
		openDateSelector(card.view);
		const outside = document.body.createEl('button');
		const control = (selector: string) => {
			const found = document.querySelector<HTMLInputElement>(selector);
			if (!found) throw new Error(`The date selector has no ${selector}.`);
			return found;
		};
		return { ...card, outside, day: control('input[type="date"]'), time: control('input[type="time"]') };
	};

	test('closes it when focus goes outside it', () => {
		const { view, day, outside } = open('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04');
		day.focus();
		outside.focus();

		dateSelectorFocusOut(view, day, outside);

		expect(view.datePopover).toBeNull();
		expect(document.querySelector('.princelists-date-popover')).toBeNull();
	});

	test('keeps it open when focus moves between its controls', () => {
		const { view, day, time } = open('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04');
		day.focus();
		time.focus();

		dateSelectorFocusOut(view, day, time);

		expect(view.datePopover).not.toBeNull();
	});

	test("keeps it open when the window loses focus, as for the date input's picker", () => {
		const { view, day } = open('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04');
		day.focus();
		vi.spyOn(document, 'hasFocus').mockReturnValue(false);

		dateSelectorFocusOut(view, day, null);

		expect(view.datePopover).not.toBeNull();
	});

	test('shows the line\'s time again in a time input left cleared', () => {
		const { view, line, time, outside } = open('- [ ] a ⏰ 2026-12-04 09:30 ⏳ 2026-12-04');
		time.focus();
		time.value = '';
		time.addEventListener('change', (evt) => dateSelectorChange(view, evt));
		time.dispatchEvent(new Event('change'));
		outside.focus();

		dateSelectorFocusOut(view, time, outside);

		expect(time.value).toBe('09:30');
		expect(line()).toBe('- [ ] a ⏰ 2026-12-04 09:30 ⏳ 2026-12-04');
	});
});

describe("the card's When", () => {
	// What a screen reader reads after the name: the described elements' text, less what they hide from it.
	const description = (el: HTMLElement) =>
		(el.getAttribute('aria-describedby') ?? '')
			.split(' ')
			.filter((id) => id !== '')
			.map((id) => {
				const described = document.getElementById(id)?.cloneNode(true) as HTMLElement;
				described.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
				return described.textContent;
			})
			.join(' ');

	test.each<[string, string | null, Reminder | null, string]>([
		['no day or time', null, null, ''],
		['a day', '2026-12-04', null, 'Friday'],
		['a day and a time', '2026-12-04', { day: '2026-12-04', time: '18:30' }, 'Friday Reminder 6:30 PM'],
		['a time with no day', null, { day: '2026-12-04', time: '18:30' }, 'Reminder Friday 6:30 PM'],
	])('is named "Date", and described by what it shows, with %s', (_case, day, reminder, described) => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date(2026, 11, 1, 12));
		const cardEl = document.body.createEl('li');
		buildWhenButton(cardEl);

		showWhen({ el: cardEl } as unknown as Card, day, reminder, '09:00');

		const button = cardEl.querySelector<HTMLElement>('.princelists-when-button');
		if (!button) throw new Error('The card has no When.');
		expect(button.getAttribute('aria-label')).toBe('Date');
		expect(description(button)).toBe(described);
	});
});
