// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import './obsidian-dom';

const DESKTOP = { isMobile: false, isPhone: false, isDesktop: true };
const { modalState, platform } = vi.hoisted(() => ({ modalState: { open: false }, platform: { isMobile: false, isPhone: false, isDesktop: true } }));

vi.mock('obsidian', () => ({
	Modal: class {
		readonly modalEl = document.body.createDiv();
		readonly contentEl = this.modalEl.createDiv();
		constructor(readonly app: unknown) {}
		setTitle(): this {
			return this;
		}
		open(): void {
			modalState.open = true;
			this.onOpen();
		}
		close(): void {
			modalState.open = false;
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
vi.mock('../../src/view/line-edit', () => ({ queueLineEdit: () => undefined, queueRemoveWhen: () => undefined }));
vi.mock('../../src/obsidian/marker', () => ({ contentStartLine: () => 0 }));
// A group write applied at once, as the view would after its queue, then the render that follows it.
vi.mock('../../src/view/group-write', () => ({
	queueGroupAction: (
		view: FakeView,
		rows: readonly number[],
		plan: (text: string, start: number, rows: readonly number[]) => { next: string } | null,
		message: (written: never) => string,
	) => {
		const written = plan(view.text, 0, rows);
		if (!written) return;
		view.text = written.next;
		view.messages.push(message(written as never));
		refreshSelectionDate(view as never);
	},
}));

const { closeSelectionDate, openSelectionDate, refreshSelectionDate } = await import('../../src/view/selection-date');

interface FakeView {
	app: object;
	text: string;
	selecting: boolean;
	selection: { lines: () => number[] };
	overdueLook: { style: { defaultReminderTime: string } };
	messages: string[];
}

// Today is 2 December 2026 for every test, so Today, Tomorrow and the month opened on are fixed.
beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(2026, 11, 2, 12));
});

afterEach(() => {
	vi.useRealTimers();
	document.body.empty();
	modalState.open = false;
	Object.assign(platform, DESKTOP);
});

function openOn(lines: string[]) {
	const view: FakeView = {
		app: {},
		text: lines.join('\n') + '\n',
		selecting: true,
		selection: { lines: () => lines.map((_, row) => row) },
		overdueLook: { style: { defaultReminderTime: '09:00' } },
		messages: [],
	};
	openSelectionDate(view as never);
	const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.body.querySelector<T>(selector);
	return { view, find, lines: () => view.text.trimEnd().split('\n'), timeField: () => find<HTMLInputElement>('input.princelists-time-field')! };
}

function typeTime(field: HTMLInputElement, typed: string): void {
	field.focus();
	field.value = typed;
	field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

test('a day sets every item\'s date, keeping its time, and leaves it open', () => {
	const { find, lines } = openOn(['- [ ] a', '- [ ] b ⏳ 2026-12-04 ⏰ 2026-12-04 18:00']);

	find('[data-day="2026-12-09"]')!.click();

	expect(lines()).toEqual(['- [ ] a ⏳ 2026-12-09', '- [ ] b ⏳ 2026-12-09 ⏰ 2026-12-09 18:00']);
	expect(modalState.open).toBe(true);
	expect(find('[aria-selected="true"]')?.dataset.day).toBe('2026-12-09');
});

test('Today sets today, and Tomorrow tomorrow', () => {
	const { find, lines } = openOn(['- [ ] a']);

	find('.princelists-date-today')!.click();
	expect(lines()).toEqual(['- [ ] a ⏳ 2026-12-02']);
	find('.princelists-date-tomorrow')!.click();
	expect(lines()).toEqual(['- [ ] a ⏳ 2026-12-03']);
});

test('opens on the shared date, chosen', () => {
	const { find } = openOn(['- [ ] a ⏳ 2027-01-15', '- [ ] b ⏳ 2027-01-15']);

	expect(find('[aria-selected="true"]')?.dataset.day).toBe('2027-01-15');
});

test('opens on today\'s month with no day chosen when the dates differ', () => {
	const { find } = openOn(['- [ ] a ⏳ 2027-01-15', '- [ ] b']);

	expect(find('[aria-selected="true"]')).toBeNull();
	expect(find('[aria-current="date"]')?.dataset.day).toBe('2026-12-02');
});

test('has no Cancel, Set or Clear', () => {
	openOn(['- [ ] a']);

	const texts = Array.from(document.body.querySelectorAll('button'), (button) => button.textContent);
	expect(texts).not.toContain('Cancel');
	expect(texts).not.toContain('Set');
	expect(texts).not.toContain('Clear');
});

test('marks the modal for the selector\'s width off a phone', () => {
	openOn(['- [ ] a']);

	expect(document.body.querySelector('.princelists-date-modal .princelists-date-selector')).not.toBeNull();
});

test('a month step leaves it open, with nothing written', () => {
	const { find, view } = openOn(['- [ ] a']);

	find('.princelists-month-grid-next')!.click();

	expect(view.messages).toEqual([]);
	expect(modalState.open).toBe(true);
});

test('Add time gives every item the default time, and today to one with no date', () => {
	const { find, lines, view, timeField } = openOn(['- [ ] a ⏳ 2026-12-04', '- [ ] b']);
	expect(timeField().isShown()).toBe(false);

	find('.princelists-add-time')!.click();

	expect(lines()).toEqual(['- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04', '- [ ] b ⏰ 2026-12-02 09:00 ⏳ 2026-12-02']);
	expect(view.messages).toEqual(['Time set on 2 items.']);
	expect(find('.princelists-add-time')!.isShown()).toBe(false);
	expect(timeField().value).toBe('9:00 AM');
});

test('a typed time sets it on every item', () => {
	const { lines, timeField } = openOn(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 09:00', '- [ ] b ⏳ 2026-12-05 ⏰ 2026-12-05 10:00']);

	typeTime(timeField(), '1830');

	expect(lines()).toEqual(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 18:30', '- [ ] b ⏳ 2026-12-05 ⏰ 2026-12-05 18:30']);
	expect(timeField().value).toBe('6:30 PM');
});

test('text that names no time writes nothing and shows the items\' time again', () => {
	const { view, timeField } = openOn(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 18:00']);

	typeTime(timeField(), 'soon');

	expect(view.messages).toEqual([]);
	expect(timeField().value).toBe('6:00 PM');
});

test('× removes every item\'s time', () => {
	const { find, lines } = openOn(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 09:00', '- [ ] b ⏳ 2026-12-05 ⏰ 2026-12-05 10:00']);

	find('.princelists-remove-time')!.click();

	expect(lines()).toEqual(['- [ ] a ⏳ 2026-12-04', '- [ ] b ⏳ 2026-12-05']);
	expect(find('.princelists-add-time')!.isShown()).toBe(true);
});

test('shows Mixed, with ×, when the times differ', () => {
	const { find, timeField } = openOn(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 09:00', '- [ ] b ⏳ 2026-12-05']);

	expect(timeField().isShown()).toBe(true);
	expect(timeField().value).toBe('');
	expect(timeField().placeholder).toBe('Mixed');
	expect(find('.princelists-remove-time')!.isShown()).toBe(true);
	expect(find('.princelists-add-time')!.isShown()).toBe(false);
});

test('shows the shared time with ×', () => {
	const { find, timeField } = openOn(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 18:00', '- [ ] b ⏳ 2026-12-05 ⏰ 2026-12-05 18:00']);

	expect(timeField().value).toBe('6:00 PM');
	expect(timeField().placeholder).toBe('');
	expect(find('.princelists-remove-time')!.isShown()).toBe(true);
});

test('closes once nothing is selected', () => {
	const { view } = openOn(['- [ ] a']);

	view.selecting = false;
	refreshSelectionDate(view as never);

	expect(modalState.open).toBe(false);
});

test('closes with the view', () => {
	const { view } = openOn(['- [ ] a']);

	closeSelectionDate(view as never);

	expect(modalState.open).toBe(false);
});

test('is a phone\'s width on a phone', () => {
	Object.assign(platform, { isMobile: true, isPhone: true, isDesktop: false });
	openOn(['- [ ] a']);

	expect(document.body.querySelector('.princelists-date-modal')).toBeNull();
});

test('on a phone or tablet shows Mixed after the label, since a time input shows no placeholder', () => {
	Object.assign(platform, { isMobile: true, isPhone: true, isDesktop: false });
	const { find, timeField } = openOn(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 09:00', '- [ ] b ⏳ 2026-12-05']);

	expect(timeField().type).toBe('time');
	expect(find('.princelists-time-mixed')!.isShown()).toBe(true);
});

test('on desktop shows Mixed only as the field\'s placeholder', () => {
	const { find } = openOn(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 09:00', '- [ ] b ⏳ 2026-12-05']);

	expect(find('.princelists-time-mixed')!.isShown()).toBe(false);
});

test('Add time hands its focus to the field, on desktop', () => {
	const { find, timeField } = openOn(['- [ ] a ⏳ 2026-12-04']);
	const addTime = find('.princelists-add-time')!;

	addTime.focus();
	addTime.click();

	expect(document.activeElement).toBe(timeField());
});

test('× hands its focus to Add time, on desktop', () => {
	const { find } = openOn(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 09:00']);
	const removeTime = find('.princelists-remove-time')!;

	removeTime.focus();
	removeTime.click();

	expect(document.activeElement).toBe(find('.princelists-add-time'));
});

test('Enter while composing in the time field writes nothing and is not prevented (#654)', () => {
	const { lines, timeField } = openOn(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 09:00']);
	const field = timeField();
	field.focus();
	field.value = '18';

	const composing = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
	field.dispatchEvent(composing);

	expect(composing.defaultPrevented).toBe(false);
	expect(field.value).toBe('18');
	expect(lines()).toEqual(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 09:00']);

	// A non-composing Enter still writes the time.
	const plain = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
	field.dispatchEvent(plain);

	expect(plain.defaultPrevented).toBe(true);
	expect(lines()).toEqual(['- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 18:00']);
});
