// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { datedItems } from '../../src/core/schedule';

const notices = vi.hoisted(() => [] as string[]);

vi.mock('obsidian', () => ({
	Notice: class {
		constructor(message: string) {
			notices.push(message);
		}
	},
	Platform: { isDesktop: true, isMobile: false, isPhone: false },
}));

const { shareSchedule, shareText } = await import('../../src/view/share-actions');

function fakeWindow(options: {
	share?: (data: ShareData) => Promise<void>;
	writeText?: (text: string) => Promise<void>;
}): Window {
	return {
		navigator: {
			...(options.share ? { share: options.share } : {}),
			clipboard: {
				writeText: options.writeText ?? vi.fn(() => Promise.resolve()),
			},
		},
	} as unknown as Window;
}

describe('shareText', () => {
	beforeEach(() => {
		notices.length = 0;
	});

	it('uses navigator.share when available without touching the clipboard or showing a notice', async () => {
		const share = vi.fn(() => Promise.resolve());
		const writeText = vi.fn(() => Promise.resolve());
		const win = fakeWindow({ share, writeText });
		const ok = await shareText(win, { title: 'Groceries', text: '- [ ] Milk', fallbackNotice: 'List copied to clipboard.' });
		expect(ok).toBe(true);
		expect(share).toHaveBeenCalledWith({ title: 'Groceries', text: '- [ ] Milk' });
		expect(writeText).not.toHaveBeenCalled();
		expect(notices).toEqual([]);
	});

	it('stays quiet when the user cancels the native share sheet with AbortError', async () => {
		const share = vi.fn(() => Promise.reject(new DOMException('Canceled', 'AbortError')));
		const writeText = vi.fn(() => Promise.resolve());
		const win = fakeWindow({ share, writeText });
		const ok = await shareText(win, { title: 'Groceries', text: '- [ ] Milk', fallbackNotice: 'List copied to clipboard.' });
		expect(ok).toBe(false);
		expect(writeText).not.toHaveBeenCalled();
		expect(notices).toEqual([]);
	});

	it('falls back to clipboard with notice when navigator.share is unavailable', async () => {
		const writeText = vi.fn(() => Promise.resolve());
		const win = fakeWindow({ writeText });
		const ok = await shareText(win, { title: 'Groceries', text: '- [ ] Milk', fallbackNotice: 'List copied to clipboard.' });
		expect(ok).toBe(true);
		expect(writeText).toHaveBeenCalledWith('- [ ] Milk');
		expect(notices).toEqual(['List copied to clipboard.']);
	});

	it('falls back to clipboard when navigator.share fails with a non-abort error', async () => {
		const share = vi.fn(() => Promise.reject(new DOMException('Denied', 'NotAllowedError')));
		const writeText = vi.fn(() => Promise.resolve());
		const win = fakeWindow({ share, writeText });
		const ok = await shareText(win, { title: 'Groceries', text: '- [ ] Milk', fallbackNotice: 'List copied to clipboard.' });
		expect(ok).toBe(true);
		expect(writeText).toHaveBeenCalledWith('- [ ] Milk');
		expect(notices).toEqual(['List copied to clipboard.']);
	});

	it('shows an error notice when clipboard fallback fails', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const writeText = vi.fn(() => Promise.reject(new Error('denied')));
		const win = fakeWindow({ writeText });
		const ok = await shareText(win, { title: 'Groceries', text: '- [ ] Milk', fallbackNotice: 'List copied to clipboard.' });
		expect(ok).toBe(false);
		expect(notices).toEqual(["Couldn't copy to the clipboard."]);
		consoleError.mockRestore();
	});
});

describe('shareSchedule', () => {
	beforeEach(() => {
		notices.length = 0;
	});

	it('shows Nothing to share when the schedule has no items', async () => {
		const win = fakeWindow({});
		const ok = await shareSchedule(win, { mode: 'groups', groups: [{ name: 'Today', items: [] }], byList: true });
		expect(ok).toBe(false);
		expect(notices).toEqual(['Nothing to share.']);
	});

	it('passes Schedule as title in groups mode via navigator.share', async () => {
		const share = vi.fn(() => Promise.resolve());
		const win = fakeWindow({ share });
		const items = datedItems('- [ ] Buy lemons ⏳ 2026-12-10', 0, { path: 'Groceries.md', name: 'Groceries' });
		const ok = await shareSchedule(win, { mode: 'groups', groups: [{ name: 'Today', items }], byList: true });
		expect(ok).toBe(true);
		expect(share).toHaveBeenCalledWith({ title: 'Schedule', text: 'Schedule\n\nToday\nGroceries\n- [ ] Buy lemons ⏳ 2026-12-10' });
		expect(notices).toEqual([]);
	});

	it('passes Schedule — <dayLabel> as title and shows the schedule clipboard notice in day mode', async () => {
		const writeText = vi.fn(() => Promise.resolve());
		const win = fakeWindow({ writeText });
		const items = datedItems('- [ ] Buy lemons ⏳ 2026-12-10', 0, { path: 'Groceries.md', name: 'Groceries' });
		const ok = await shareSchedule(win, { mode: 'day', dayLabel: 'Thursday, December 10', items, byList: false });
		expect(ok).toBe(true);
		expect(writeText).toHaveBeenCalledWith('Schedule — Thursday, December 10\n\n- [ ] Buy lemons ⏳ 2026-12-10 (Groceries)');
		expect(notices).toEqual(['Schedule copied to clipboard.']);
	});
});
