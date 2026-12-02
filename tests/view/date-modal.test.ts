// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import './obsidian-dom';

const { modalState } = vi.hoisted(() => ({ modalState: { open: false } }));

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
	Platform: { isMobile: false, isPhone: false, isDesktop: true },
	getLanguage: () => 'en',
	setIcon: () => undefined,
}));
vi.mock('../../src/view/card-tools', () => ({ CARD_TOOLS_CLASS: 'princelists-card-tools', placeCardPopover: () => undefined }));
vi.mock('../../src/view/line-edit', () => ({ queueLineEdit: () => undefined, queueRemoveWhen: () => undefined }));

const { DateModal } = await import('../../src/view/date-modal');

// Today is 2 December 2026 for every test, so Today, Tomorrow and the month opened on are fixed.
beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date(2026, 11, 2, 12));
});

afterEach(() => {
	vi.useRealTimers();
	document.body.empty();
	modalState.open = false;
});

function openOn(chosen: string | null) {
	const set: string[] = [];
	new DateModal({} as never, chosen, (day) => set.push(day)).open();
	return { set, find: (selector: string) => document.body.querySelector<HTMLElement>(selector) };
}

test('a day sets it and closes', () => {
	const { set, find } = openOn(null);

	find('[data-day="2026-12-09"]')!.click();

	expect(set).toEqual(['2026-12-09']);
	expect(modalState.open).toBe(false);
});

test('Today sets today, and Tomorrow tomorrow', () => {
	const today = openOn(null);
	today.find('.princelists-date-today')!.click();
	const tomorrow = openOn(null);
	tomorrow.find('.princelists-date-tomorrow')!.click();

	expect([...today.set, ...tomorrow.set]).toEqual(['2026-12-02', '2026-12-03']);
});

test('opens on the shared date, chosen', () => {
	const { find } = openOn('2027-01-15');

	expect(find('[aria-selected="true"]')?.dataset.day).toBe('2027-01-15');
});

test('opens on today\'s month with no day chosen', () => {
	const { find } = openOn(null);

	expect(find('[aria-selected="true"]')).toBeNull();
	expect(find('[aria-current="date"]')?.dataset.day).toBe('2026-12-02');
});

test('has no Cancel or Set, and no date input', () => {
	openOn(null);

	const texts = Array.from(document.body.querySelectorAll('button'), (button) => button.textContent);
	expect(texts).not.toContain('Cancel');
	expect(texts).not.toContain('Set');
	expect(document.body.querySelector('input')).toBeNull();
});

test('marks the modal for the selector\'s width off a phone', () => {
	openOn(null);

	expect(document.body.querySelector('.princelists-date-modal .princelists-date-selector')).not.toBeNull();
});

test('a month step leaves it open, with nothing set', () => {
	const { set, find } = openOn(null);

	find('.princelists-month-grid-next')!.click();

	expect(set).toEqual([]);
	expect(modalState.open).toBe(true);
});
