// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { formatTime, type Reminder } from '../../src/core/reminder';
import type { Card } from '../../src/view/card';
import type { PrinceListView } from '../../src/view/list-view';
import './obsidian-dom';

const { landing, platform, openedModals } = vi.hoisted(() => ({
	landing: { write: (_change: (line: string) => string, _afterWrite?: () => void): void => undefined },
	platform: { isMobile: false, isPhone: false, isTablet: false, isDesktop: true, isDesktopApp: false },
	openedModals: [] as unknown[],
}));
const DESKTOP = { ...platform };

vi.mock('obsidian', () => ({
	DropdownComponent: class {
		readonly selectEl: HTMLSelectElement;
		constructor(containerEl: HTMLElement) {
			this.selectEl = containerEl.createEl('select');
		}
		addOption(value: string, display: string): this {
			const option = this.selectEl.createEl('option', { text: display });
			option.value = value;
			return this;
		}
		getValue(): string {
			return this.selectEl.value;
		}
		setValue(value: string): this {
			this.selectEl.value = value;
			return this;
		}
	},
	Modal: class {
		readonly contentEl = document.body.createDiv();
		constructor(readonly app: unknown) {}
		setTitle(): this {
			return this;
		}
		open(): void {
			openedModals.push(this);
			this.onOpen();
		}
		close(): void {
			this.onClose();
		}
		onOpen(): void {}
		onClose(): void {}
	},
	Platform: platform,
	getLanguage: () => 'en',
	setIcon: () => undefined,
}));
vi.mock('../../src/view/card-tools', () => ({ CARD_TOOLS_CLASS: 'princelists-card-tools', placeCardPopover: () => undefined }));
// What the view's key handler needs from the rest of the view, with no other popover, field or drawn block open.
vi.mock('../../src/view/add-button', () => ({}));
vi.mock('../../src/view/card', () => ({}));
vi.mock('../../src/view/card-repeat', () => ({ isInRepeatPopover: () => false }));
vi.mock('../../src/view/card-tags', () => ({}));
vi.mock('../../src/view/fields', () => ({}));
vi.mock('../../src/view/filter', () => ({}));
vi.mock('../../src/view/field-undo', () => ({}));
vi.mock('../../src/view/heading-field', () => ({}));
vi.mock('../../src/view/notes-blocks', () => ({ eventInDrawnListBlock: () => false }));
// Each write lands at once, through `landing`, which the test points at its line.
vi.mock('../../src/view/line-edit', async () => {
	const { removeWhen } = await import('../../src/core/repeat-line');
	return {
		queueLineEdit: (_view: unknown, _line: number, change: (line: string) => string, afterWrite?: () => void) => landing.write(change, afterWrite),
		queueRemoveWhen: (_view: unknown, _line: number, afterWrite?: () => void) => landing.write((text) => removeWhen(text).line, afterWrite),
	};
});

const { dateSelectorChange, dateSelectorClick, dateSelectorFocusOut, openDateSelector, refreshDateSelector } = await import('../../src/view/date-selector');
const { buildWhenButton, showWhen } = await import('../../src/view/card-when');
const { onKeyDown } = await import('../../src/view/field-events');

// Every test's today is 1 December 2026.
beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(2026, 11, 1, 12));
});

afterEach(() => {
	document.body.replaceChildren();
	Object.assign(platform, DESKTOP);
	openedModals.length = 0;
	vi.useRealTimers();
	vi.restoreAllMocks();
});

// A card holding `text`, whose writes change it, then redraw the card's selector, then run the write's
// own follow-up, in the order the view's line edits do. Clicks and changes in the card reach the
// selector as the view's delegated listeners pass them.
function cardOn(text: string): { view: PrinceListView; line: () => string; setLine: (changed: string) => void } {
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
	cardEl.addEventListener('click', (evt) => dateSelectorClick(view, evt.target as HTMLElement));
	cardEl.addEventListener('change', (evt) => dateSelectorChange(view, evt));
	cardEl.addEventListener('keydown', (evt) => onKeyDown(view, evt));
	return { view, line: () => text, setLine: (changed) => (text = changed) };
}

function find<T extends HTMLElement = HTMLElement>(selector: string): T {
	const found = document.querySelector<T>(selector);
	if (!found) throw new Error(`The date selector has no ${selector}.`);
	return found;
}

function button(name: string): HTMLElement {
	const found = Array.from(document.querySelectorAll<HTMLElement>('button')).find((each) => each.textContent === name || each.getAttribute('aria-label') === name);
	if (!found) throw new Error(`The date selector has no ${name} button.`);
	return found;
}

const dayCell = (day: string) => find(`[data-day="${day}"]`);
const timeList = () => find<HTMLSelectElement>('select');
const timeRowUnused = (view: PrinceListView) =>
	view.datePopover?.controls.timeRow.classList.contains('princelists-time-row-unused');
const shownMonth = () => find('.princelists-month-grid-title').textContent;

// What a screen reader names a control: its aria-label, else the element its aria-labelledby names, else its text.
function nameOf(el: HTMLElement): string | null {
	const labelledBy = el.getAttribute('aria-labelledby');
	return el.getAttribute('aria-label') ?? (labelledBy ? (document.getElementById(labelledBy)?.textContent ?? null) : el.textContent);
}

// A click gives what it lands on focus first, as Chromium does.
function click(el: HTMLElement): void {
	el.focus();
	el.click();
}

test('a day sets the date and the selector stays open', () => {
	const { view, line } = cardOn('- [ ] a');
	openDateSelector(view);
	const day = dayCell('2026-12-10');

	click(day);

	expect(line()).toBe('- [ ] a ⏳ 2026-12-10');
	expect(view.datePopover).not.toBeNull();
	expect(document.activeElement).toBe(day);
	expect(day.isConnected).toBe(true);
	expect(day.getAttribute('aria-selected')).toBe('true');
});

test('Today and Tomorrow set the date', () => {
	const { view, line } = cardOn('- [ ] a');
	openDateSelector(view);

	click(button('Today'));
	expect(line()).toBe('- [ ] a ⏳ 2026-12-01');

	click(button('Tomorrow'));
	expect(line()).toBe('- [ ] a ⏳ 2026-12-02');
	expect(view.datePopover).not.toBeNull();
});

test('keeps an off-step time', () => {
	const { view, line } = cardOn('- [ ] a ⏰ 2026-12-04 18:05 ⏳ 2026-12-04');
	openDateSelector(view);

	expect(timeList().value).toBe('18:05');
	expect(timeList().options).toHaveLength(97);
	expect(line()).toBe('- [ ] a ⏰ 2026-12-04 18:05 ⏳ 2026-12-04');
});

test('a time from the list writes it', () => {
	const { view, line } = cardOn('- [ ] a ⏰ 2026-12-04 18:05 ⏳ 2026-12-04');
	openDateSelector(view);
	const list = timeList();
	list.focus();

	list.value = '18:30';
	list.dispatchEvent(new Event('change', { bubbles: true }));

	expect(line()).toBe('- [ ] a ⏰ 2026-12-04 18:30 ⏳ 2026-12-04');
	expect(list.options).toHaveLength(96);
	expect(list.value).toBe('18:30');
});

test('a time list with focus keeps what it shows', () => {
	const { view, setLine } = cardOn('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04');
	openDateSelector(view);
	timeList().focus();

	setLine('- [ ] a ⏰ 2026-12-04 18:30 ⏳ 2026-12-04');
	refreshDateSelector(view);

	expect(timeList().value).toBe('09:00');
});

test("labels each time in the language's clock", () => {
	const { view } = cardOn('- [ ] a ⏰ 2026-12-04 18:05 ⏳ 2026-12-04');
	openDateSelector(view);

	const option = Array.from(timeList().options).find((each) => each.value === '18:05');

	expect(option?.textContent).toBe(formatTime('18:05', 'en'));
});

test('keeps the month paged to', () => {
	const { view } = cardOn('- [ ] a ⏳ 2026-12-04');
	openDateSelector(view);

	click(button('Next month'));
	click(button('Add time'));

	expect(shownMonth()).toBe('January 2027');
});

test('follows the line', () => {
	const { view, setLine } = cardOn('- [ ] a ⏳ 2026-12-04');
	openDateSelector(view);

	setLine('- [ ] a ⏳ 2027-03-02');
	refreshDateSelector(view);

	expect(shownMonth()).toBe('March 2027');
	expect(dayCell('2027-03-02').getAttribute('aria-selected')).toBe('true');
});

test('a key on a day moves in the grid, and Escape still closes the selector', () => {
	const { view } = cardOn('- [ ] a ⏳ 2026-12-04');
	openDateSelector(view);
	const press = (key: string) => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

	press('ArrowRight');
	expect(document.activeElement).toBe(dayCell('2026-12-05'));
	expect(view.datePopover).not.toBeNull();

	press('Escape');
	expect(view.datePopover).toBeNull();
	expect(document.querySelector('.princelists-date-popover')).toBeNull();
});

test('tabs through Today, Tomorrow, ‹, ›, the grid, the time, then Remove date', () => {
	const { view } = cardOn('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04');
	openDateSelector(view);
	const stops = Array.from(view.datePopover?.el.querySelectorAll<HTMLElement>('button, select, [tabindex="0"]') ?? []).filter((each) => each.isShown() && !each.hidden);

	expect(stops.map(nameOf)).toEqual(['Today', 'Tomorrow', 'Previous month', 'Next month', dayCell('2026-12-04').getAttribute('aria-label'), 'Time', 'Remove time', 'Remove date']);
});

test('the time is one box: Add time while the line has no ⏰, else the time list and × at its end', () => {
	const { view, setLine } = cardOn('- [ ] a ⏳ 2026-12-04');
	openDateSelector(view);
	const box = button('Add time').parentElement;
	expect(button('Add time').isShown()).toBe(true);
	expect(timeList().isShown()).toBe(false);
	expect(button('Remove time').isShown()).toBe(false);
	expect(timeRowUnused(view)).toBe(false);

	setLine('- [ ] a ⏰ 2026-12-04 18:00 ⏳ 2026-12-04');
	refreshDateSelector(view);

	expect(timeRowUnused(view)).toBe(false);
	expect(button('Add time').isShown()).toBe(false);
	expect(timeList().isShown()).toBe(true);
	expect(button('Remove time').isShown()).toBe(true);
	expect(timeList().parentElement).toBe(box);
	expect(box?.lastElementChild).toBe(button('Remove time'));
});

test('names the time list by its visible label', () => {
	const { view } = cardOn('- [ ] a ⏰ 2026-12-04 18:00 ⏳ 2026-12-04');
	openDateSelector(view);
	const list = timeList();
	const label = document.getElementById(list.getAttribute('aria-labelledby') ?? '');

	expect(label?.textContent).toBe('Time');
	expect(label?.isShown()).toBe(true);
	expect(list.hasAttribute('aria-label')).toBe(false);
});

test('Remove time removes the time, and Add time takes its focus', () => {
	const { view, line } = cardOn('- [ ] a ⏰ 2026-12-04 18:00 ⏳ 2026-12-04');
	openDateSelector(view);

	click(button('Remove time'));

	expect(line()).toBe('- [ ] a ⏳ 2026-12-04');
	expect(view.datePopover).not.toBeNull();
	expect(document.activeElement).toBe(button('Add time'));
});

test('Remove date is always shown, and disabled while the line has no date', () => {
	const { view, setLine } = cardOn('- [ ] a');
	openDateSelector(view);
	const removeDate = button('Remove date') as HTMLButtonElement;
	expect(removeDate.isShown()).toBe(true);
	expect(removeDate.disabled).toBe(true);

	setLine('- [ ] a ⏳ 2026-12-04');
	refreshDateSelector(view);

	expect(removeDate.isShown()).toBe(true);
	expect(removeDate.disabled).toBe(false);
});

test('Remove date empties the grid, which takes focus on today before Remove date is disabled', () => {
	const { view, line } = cardOn('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04');
	// Disabling the focused button blurs it, as Chromium does and jsdom doesn't, and the view hears the
	// focusout, which closes the popover when focus went nowhere.
	const disabled = Object.getOwnPropertyDescriptor(HTMLButtonElement.prototype, 'disabled');
	vi.spyOn(HTMLButtonElement.prototype, 'disabled', 'set').mockImplementation(function (this: HTMLButtonElement, value: boolean) {
		disabled?.set?.call(this, value);
		if (value && this.doc.activeElement === this) this.blur();
	});
	vi.spyOn(document, 'hasFocus').mockReturnValue(true);
	view.card?.el.addEventListener('focusout', (evt) => dateSelectorFocusOut(view, evt.target as HTMLElement, evt.relatedTarget as HTMLElement | null));
	openDateSelector(view);
	const removeDate = button('Remove date') as HTMLButtonElement;

	click(removeDate);

	expect(line()).toBe('- [ ] a');
	expect(view.datePopover).not.toBeNull();
	expect(document.querySelector('[aria-selected="true"]')).toBeNull();
	expect(removeDate.disabled).toBe(true);
	expect(document.activeElement).toBe(dayCell('2026-12-01'));
});

test('opens as a popover on a tablet and a modal on a phone', () => {
	Object.assign(platform, { isMobile: true, isPhone: false, isTablet: true, isDesktop: false });
	const tablet = cardOn('- [ ] a');
	openDateSelector(tablet.view);
	expect(document.querySelector('.princelists-date-popover')).not.toBeNull();
	expect(openedModals).toHaveLength(0);
	document.body.replaceChildren();

	Object.assign(platform, { isPhone: true, isTablet: false });
	const phone = cardOn('- [ ] a');
	openDateSelector(phone.view);
	expect(document.querySelector('.princelists-date-popover')).toBeNull();
	expect(openedModals).toHaveLength(1);
	expect(phone.view.datePopover?.modal).toBe(openedModals[0]);
});

test('takes the mobile class on a phone or tablet, as the modal sits outside the view', () => {
	Object.assign(platform, { isMobile: true, isPhone: true, isTablet: false, isDesktop: false });
	const { view } = cardOn('- [ ] a');
	openDateSelector(view);

	expect(view.datePopover?.el.classList.contains('princelists-is-mobile')).toBe(true);
});

test('focuses the grid on desktop only', () => {
	const desktop = cardOn('- [ ] a ⏳ 2026-12-04');
	openDateSelector(desktop.view);
	expect(document.activeElement).toBe(dayCell('2026-12-04'));
	document.body.replaceChildren();

	Object.assign(platform, { isMobile: true, isTablet: true, isDesktop: false });
	const tablet = cardOn('- [ ] a ⏳ 2026-12-04');
	openDateSelector(tablet.view);
	expect(document.activeElement).toBe(document.body);
});

// Focus would scroll the list to the grid before the popover is placed, while it still hangs in the card.
test('focuses the grid without scrolling the list', () => {
	const focus = vi.spyOn(HTMLElement.prototype, 'focus');
	openDateSelector(cardOn('- [ ] a ⏳ 2026-12-04').view);
	expect(focus.mock.contexts).toEqual([dayCell('2026-12-04')]);
	expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
});

test("shows no time controls for a ⏰ without a When, and keeps their row's place", () => {
	const { view, line, setLine } = cardOn('- [ ] a ⏰ 2026-12-04 18:00');
	openDateSelector(view);

	expect(button('Add time').isShown()).toBe(false);
	expect(timeList().isShown()).toBe(false);
	expect(button('Remove time').isShown()).toBe(false);
	expect(view.datePopover?.controls.timeRow.isShown()).toBe(true);
	expect(timeRowUnused(view)).toBe(true);
	expect(line()).toBe('- [ ] a ⏰ 2026-12-04 18:00');

	setLine('- [ ] a ⏰ 2026-12-04 18:00 ⏳ 2026-12-04');
	refreshDateSelector(view);

	expect(timeRowUnused(view)).toBe(false);
});

test('Add time on an item with no date sets today and the default time', () => {
	const { view, line } = cardOn('- [ ] a');
	openDateSelector(view);

	click(button('Add time'));

	expect(line()).toBe('- [ ] a ⏰ 2026-12-01 09:00 ⏳ 2026-12-01');
	expect(view.datePopover).not.toBeNull();
	expect(document.activeElement).toBe(timeList());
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
		return { ...card, outside, day: dayCell('2026-12-04'), time: timeList() };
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

	test('keeps it open when the window loses focus', () => {
		const { view, day } = open('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04');
		day.focus();
		vi.spyOn(document, 'hasFocus').mockReturnValue(false);

		dateSelectorFocusOut(view, day, null);

		expect(view.datePopover).not.toBeNull();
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
		const cardEl = document.body.createEl('li');
		buildWhenButton(cardEl);

		showWhen({ el: cardEl } as unknown as Card, day, reminder, '09:00');

		const button = cardEl.querySelector<HTMLElement>('.princelists-when-button');
		if (!button) throw new Error('The card has no When.');
		expect(button.getAttribute('aria-label')).toBe('Date');
		expect(description(button)).toBe(described);
	});
});
