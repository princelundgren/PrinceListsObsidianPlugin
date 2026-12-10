// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { ArchiveDelay } from '../../src/obsidian/archive-delay';
import type { OverdueLook } from '../../src/obsidian/overdue-look';

const { undoNotices, openedMenus, openedModals } = vi.hoisted(() => ({
	undoNotices: [] as { message: string; undo: () => void }[],
	openedMenus: [] as { titles: string[]; handlers: Map<string, () => void>; hide: () => void }[],
	openedModals: [] as { modal: { close: () => void; contentEl: HTMLElement }; closed: boolean }[],
}));

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false, isPhone: false },
	getLinkpath: (link: string) => link,
	getLanguage: () => 'en',
	setIcon: () => {},
	setTooltip: () => {},
	debounce: (fn: () => void) => Object.assign(fn, { cancel: () => {} }),
	Keymap: {
		isModifier: (evt: MouseEvent | KeyboardEvent, mod: string) => {
			if (mod === 'Mod') return evt.metaKey || evt.ctrlKey;
			if (mod === 'Shift') return evt.shiftKey;
			return false;
		},
		isModEvent: (evt: MouseEvent) => evt.metaKey || evt.ctrlKey,
	},
	Notice: class {},
	Menu: class {
		readonly titles: string[] = [];
		readonly handlers = new Map<string, () => void>();
		private hideFns: (() => void)[] = [];
		addItem(cb: (item: { setTitle: (t: string) => unknown; setIcon: () => unknown; onClick: (fn: () => void) => unknown }) => void) {
			let title = '';
			let handler = () => {};
			const item = {
				setTitle: (t: string) => {
					title = t;
					return item;
				},
				setIcon: () => item,
				onClick: (fn: () => void) => {
					handler = fn;
					return item;
				},
			};
			cb(item);
			this.titles.push(title);
			this.handlers.set(title, handler);
			return this;
		}
		addSeparator() {
			return this;
		}
		onHide(fn: () => void) {
			this.hideFns.push(fn);
		}
		showAtMouseEvent() {
			openedMenus.push({ titles: this.titles, handlers: this.handlers, hide: () => this.hide() });
		}
		showAtPosition() {
			openedMenus.push({ titles: this.titles, handlers: this.handlers, hide: () => this.hide() });
		}
		hide() {
			for (const fn of this.hideFns) fn();
		}
	},
	Modal: class {
		contentEl = document.createElement('div');
		scope = { register: () => {} };
		setTitle() {}
		open() {
			const record = { modal: this as unknown as { close: () => void; contentEl: HTMLElement }, closed: false };
			openedModals.push(record);
			(this as unknown as { onOpen?: () => void }).onOpen?.();
		}
		close() {
			const record = openedModals.find((r) => r.modal === (this as unknown));
			if (record) record.closed = true;
			(this as unknown as { onClose?: () => void }).onClose?.();
		}
	},
	AbstractInputSuggest: class {},
	FuzzySuggestModal: class {},
	ItemView: class {},
	TextFileView: class {},
	Component: class {
		register() {}
		registerEvent() {}
		registerDomEvent(el: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions) {
			el.addEventListener(type, listener, options);
		}
		addChild<T>(c: T): T {
			return c;
		}
		removeChild<T>(c: T): T {
			return c;
		}
	},
	MarkdownRenderChild: class {
		constructor(public containerEl: HTMLElement) {}
		register() {}
		registerEvent() {}
		registerDomEvent(el: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions) {
			el.addEventListener(type, listener, options);
		}
		addChild<T>(c: T): T {
			return c;
		}
		removeChild<T>(c: T): T {
			return c;
		}
	},
	getFrontMatterInfo: (text: string) => {
		const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
		if (!m) return { exists: false, from: 0, to: 0, contentStart: 0, frontmatter: '' };
		return { exists: true, from: 4, to: 4 + (m[1]?.length ?? 0), contentStart: m[0].length, frontmatter: m[1] ?? '' };
	},
	parseYaml: (yaml: string) => (yaml.includes('princelists: true') ? { princelists: true } : {}),
	parseFrontMatterTags: () => [],
}));

vi.mock('../../src/view/notes', () => ({
	renderInline: () => null,
	renderNotes: () => null,
	handleLinkClick: () => false,
	handleLinkMenu: () => false,
	NOTES_CHECKBOX_SELECTOR: '.princelists-card-notes input[type="checkbox"]',
	NOTES_DRAWN_CHECKBOX_SELECTOR: '.princelists-notes-checkbox',
}));
vi.mock('../../src/view/notes-editor', () => ({
	NOTES_CODEMIRROR_CLASS: 'princelists-notes-cm',
	showNotesEditor: () => null,
	lockNotesEditor: () => {},
}));
vi.mock('../../src/view/delete', () => ({
	showUndoNotice: (message: string, undo: () => void) => undoNotices.push({ message, undo }),
}));
vi.mock('../../src/obsidian/calendar-store', () => ({ isCalendarEnabled: () => false }));

const { ListBlock } = await import('../../src/view/list-block');
const { openSelectionTags } = await import('../../src/view/selection-bar');

const LIST_TEXT = '---\nprincelists: true\n---\n- [ ] Buy milk #errands\n- [ ] Walk dog\n## Later\n- [ ] Call mom\n';

beforeEach(() => {
	vi.clearAllMocks();
	undoNotices.length = 0;
	for (const menu of openedMenus) menu.hide();
	openedMenus.length = 0;
	openedModals.length = 0;
	document.body.replaceChildren();
});

async function mountBlock(initialText = LIST_TEXT, parentEl?: HTMLElement) {
	const disk = { value: initialText };
	const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
	const app = {
		vault: {
			on: () => ({}),
			cachedRead: vi.fn(async () => disk.value),
			read: vi.fn(async () => disk.value),
			process: vi.fn(async (_f: TFile, fn: (data: string) => string) => {
				disk.value = fn(disk.value);
				return disk.value;
			}),
		},
		metadataCache: {
			on: () => ({}),
			getFirstLinkpathDest: () => file,
		},
		workspace: { on: () => ({}) },
	} as unknown as App;
	const archiveDelay = { ms: 24 * 60 * 60 * 1000, onChange: () => ({}) } as unknown as ArchiveDelay;
	const overdueLook = {
		style: { label: 'relative', overdueColor: 'none', todayColor: 'none', upcomingColor: 'none', starColor: 'none', tagColor: 'none', defaultReminderTime: '09:00' },
		onChange: () => ({}),
	} as unknown as OverdueLook;
	const container = (parentEl ?? document.body).appendChild(document.createElement('div'));
	const block = new ListBlock(app, container, '[[Groceries]]', 'Note.md', archiveDelay, overdueLook);
	block.onload();
	await Promise.resolve();
	await Promise.resolve();
	return { block, disk, container };
}

describe('ListBlock multi-row selection and action bar', () => {
	test('top-level block builds a selection bar, while compact nested block does not', async () => {
		const { block: top } = await mountBlock();
		expect(top.selectionBarEl).not.toBeNull();
		expect(top.contentEl.contains(top.selectionBarEl)).toBe(true);
		expect(top.dragHost().selectsOnHold).toBe(true);

		const listViewEl = document.body.appendChild(document.createElement('div'));
		listViewEl.classList.add('princelists-content');
		const { block: nested } = await mountBlock(LIST_TEXT, listViewEl);
		expect(nested.compact).toBe(true);
		expect(nested.selectionBarEl).toBeNull();
		expect(nested.dragHost().selectsOnHold).toBe(false);
	});

	test('Cmd+click and Shift+click select rows, show the bar, and Done/Escape/empty space clear selection', async () => {
		const { block } = await mountBlock();
		const rows = Array.from(block.rowsEl.querySelectorAll<HTMLElement>('.princelists-item'));
		expect(rows).toHaveLength(3);
		const bar = block.selectionBarEl!;

		rows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		expect(block.selecting).toBe(true);
		expect(block.selection.lines()).toEqual([3]);
		expect(rows[0]!.classList.contains('princelists-selected')).toBe(true);
		expect(bar.getAttribute('aria-label')).toBe('1 selected');

		rows[2]!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
		expect(block.selection.lines()).toEqual([3, 4, 5, 6]);
		expect(bar.getAttribute('aria-label')).toBe('4 selected');

		bar.querySelector<HTMLButtonElement>('.princelists-selection-done')!.click();
		expect(block.selecting).toBe(false);
		expect(block.selection.lines()).toEqual([]);

		// Select again and clear with Escape
		rows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		expect(block.selecting).toBe(true);
		block.contentEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(block.selecting).toBe(false);

		// Select again and clear with Shift+ArrowDown then empty-space click
		rows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		block.contentEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true }));
		expect(block.selection.lines()).toEqual([3, 4]);
		block.rowsEl.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(block.selecting).toBe(false);
	});

	test('Delete on the selection bar deletes selected items in one write and offers Undo', async () => {
		const { block, disk } = await mountBlock();
		const rows = Array.from(block.rowsEl.querySelectorAll<HTMLElement>('.princelists-item'));

		rows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		rows[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		expect(block.selection.lines()).toEqual([3, 4]);

		block.selectionBarEl!.querySelector<HTMLButtonElement>('.princelists-selection-delete')!.click();
		await block.enqueue(async () => {});

		expect(block.selecting).toBe(false);
		expect(disk.value).not.toContain('Buy milk');
		expect(disk.value).not.toContain('Walk dog');
		expect(disk.value).toContain('Call mom');
		expect(undoNotices).toHaveLength(1);
		expect(undoNotices[0]!.message).toBe('2 items deleted.');

		undoNotices[0]!.undo();
		await block.enqueue(async () => {});
		expect(disk.value).toBe(LIST_TEXT);
	});

	test('right-clicking an unselected row offers Select first; right-clicking a selected row opens the selection menu', async () => {
		const { block } = await mountBlock();
		const rows = Array.from(block.rowsEl.querySelectorAll<HTMLElement>('.princelists-item'));

		rows[0]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		expect(openedMenus).toHaveLength(1);
		expect(openedMenus[0]!.titles[0]).toBe('Select');

		openedMenus[0]!.handlers.get('Select')!();
		expect(block.selecting).toBe(true);
		expect(block.selection.lines()).toEqual([3]);

		rows[0]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
		expect(openedMenus).toHaveLength(2);
		expect(openedMenus[1]!.titles).toContain('Move to heading…');
		expect(openedMenus[1]!.titles).toContain('Delete 1 item');
		expect(openedMenus[1]!.titles).not.toContain('Select');
	});

	test('Tag… on an embedded selection opens Obsidian TagModal, shows partial tag chips, and closes when selection ends', async () => {
		const { block } = await mountBlock();
		const rows = Array.from(block.rowsEl.querySelectorAll<HTMLElement>('.princelists-item'));

		rows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		rows[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));

		openSelectionTags(block);
		expect(openedModals).toHaveLength(1);
		expect(block.activeModals.size).toBe(1);
		const chipText = openedModals[0]!.modal.contentEl.querySelector('.princelists-card-tag')?.textContent ?? '';
		expect(chipText).toContain('#errands 1 of 2');

		block.selectionBarEl!.querySelector<HTMLButtonElement>('.princelists-selection-done')!.click();
		expect(openedModals[0]!.closed).toBe(true);
		expect(block.activeModals.size).toBe(0);
	});

	test('Escape yields while a selection bar menu is open, and clicking another bar button opens its menu', async () => {
		const { block } = await mountBlock();
		const rows = Array.from(block.rowsEl.querySelectorAll<HTMLElement>('.princelists-item'));
		rows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		expect(block.selecting).toBe(true);

		const dateBtn = block.selectionBarEl!.querySelector<HTMLButtonElement>('.princelists-selection-date')!;
		const moreBtn = block.selectionBarEl!.querySelector<HTMLButtonElement>('.princelists-selection-more')!;

		dateBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
		dateBtn.click();
		expect(openedMenus).toHaveLength(1);
		expect(block.shownMenu).not.toBeNull();

		// Escape while a bar menu is open must not clear selection or swallow Escape from Obsidian's Menu scope
		const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
		block.contentEl.dispatchEvent(esc);
		expect(block.selecting).toBe(true);
		expect(esc.defaultPrevented).toBe(false);

		// Clicking another bar button's SVG icon while Date's menu is open must not be swallowed by registerMenuPress
		const svgIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		moreBtn.appendChild(svgIcon);
		svgIcon.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
		svgIcon.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
		expect(openedMenus).toHaveLength(2);
	});

	test('dragging a selected row maps drawn lines once even after a line shift between track and drop', async () => {
		const { block, disk } = await mountBlock();
		const rows = Array.from(block.rowsEl.querySelectorAll<HTMLElement>('.princelists-item'));
		rows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		rows[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		expect(block.selection.lines()).toEqual([3, 4]);

		const host = block.dragHost();
		expect(host.dragged(3)).toEqual([3, 4]);
		const t1 = host.track(3);
		const t2 = host.track(4);
		// Shift every line down by +1 before drop (simulating an edit landing while dragging)
		const shifted = disk.value.replace('- [ ] Buy milk', '- [ ] Inserted\n- [ ] Buy milk');
		disk.value = shifted;
		block.onOwnWrite(shifted);
		block.editing.applyOwn(shifted, { start: 3, delta: 1, kind: 'insert' });
		// Tracked handles still report drawn lines [3, 4] for aimCarried, and drop maps them once to [4, 5]
		expect(t1.line).toBe(3);
		expect(t2.line).toBe(4);
		host.untrack(t1);
		host.untrack(t2);
		host.drop(3, { group: { place: { endOf: 5 }, line: 6, above: false }, rows: [3, 4] });
		await block.enqueue(async () => {});

		expect(disk.value.indexOf('## Later')).toBeLessThan(disk.value.indexOf('Buy milk'));
		expect(disk.value.indexOf('## Later')).toBeLessThan(disk.value.indexOf('Walk dog'));
		expect(disk.value.indexOf('Inserted')).toBeLessThan(disk.value.indexOf('## Later'));
		expect(undoNotices).toHaveLength(1);
		expect(undoNotices[0]!.message).toBe('2 items moved.');
	});

	test('Remove date on a selection reports removed repeats in the Undo notice (#664)', async () => {
		const content = '---\nprincelists: true\n---\n- [ ] a 🔁 every week ⏳ 2026-12-01\n- [ ] b ⏳ 2026-12-02\n';
		const { block, disk } = await mountBlock(content);
		const rows = Array.from(block.rowsEl.querySelectorAll<HTMLElement>('.princelists-item'));
		rows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		rows[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));

		const dateBtn = block.selectionBarEl!.querySelector<HTMLButtonElement>('.princelists-selection-date')!;
		dateBtn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
		dateBtn.click();
		expect(openedMenus).toHaveLength(1);
		openedMenus[0]!.handlers.get('Remove date')!();
		await block.enqueue(async () => {});

		expect(disk.value).toBe('---\nprincelists: true\n---\n- [ ] a\n- [ ] b\n');
		expect(undoNotices).toHaveLength(1);
		expect(undoNotices[0]!.message).toBe('Date removed from 2 items. 1 repeat removed with it.');
	});

	test('clicking a selected row checkbox ticks all selected items in one write with Undo and keeps the selection (#377)', async () => {
		const { block, disk } = await mountBlock();
		const rows = Array.from(block.rowsEl.querySelectorAll<HTMLElement>('.princelists-item'));
		rows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		rows[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
		expect(block.selection.lines()).toEqual([3, 4]);

		const box = rows[0]!.querySelector<HTMLInputElement>('.princelists-checkbox')!;
		box.focus();
		box.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
		await block.enqueue(async () => {});

		expect(disk.value).toMatch(/- \[x\] Buy milk .*#errands/);
		expect(disk.value).toMatch(/- \[x\] Walk dog/);
		expect(disk.value).toContain('- [ ] Call mom');
		expect(block.selecting).toBe(true);
		expect(block.selection.lines()).toEqual([3, 4]);
		expect(undoNotices).toHaveLength(1);
		expect(undoNotices[0]!.message).toBe('2 items ticked.');

		// Focus moves off the replaced checkbox to the block container so Escape still ends selection.
		expect(document.activeElement).toBe(block.selectionFocusEl);
		document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(block.selecting).toBe(false);
	});
});
