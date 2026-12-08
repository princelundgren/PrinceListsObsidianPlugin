// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { ArchiveDelay } from '../../src/obsidian/archive-delay';
import type { OverdueLook } from '../../src/obsidian/overdue-look';

const refloatCardPopoverSpy = vi.fn();

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false, isPhone: false },
	getLinkpath: (link: string) => link,
	getLanguage: () => 'en',
	setIcon: () => {},
	setTooltip: () => {},
	debounce: (fn: () => void) => Object.assign(fn, { cancel: () => {} }),
	Keymap: { isModifier: () => false },
	Notice: class {},
	Menu: class {},
	Modal: class {},
	AbstractInputSuggest: class {},
	FuzzySuggestModal: class {},
	ItemView: class {},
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
		private cleanups: Array<() => void> = [];
		constructor(public containerEl: HTMLElement) {}
		register(cb: () => void) {
			this.cleanups.push(cb);
		}
		registerEvent() {}
		registerDomEvent(el: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions) {
			el.addEventListener(type, listener, options);
			this.cleanups.push(() => el.removeEventListener(type, listener, options));
		}
		unload() {
			this.onunload();
			for (const cb of this.cleanups.splice(0)) cb();
		}
		onunload() {}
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
vi.mock('../../src/view/notes-editor', () => ({ showNotesEditor: () => null, lockNotesEditor: () => {} }));
vi.mock('../../src/view/notes-keys', () => ({ applyNotesFormat: () => {} }));
vi.mock('../../src/view/open-item', () => ({ openItemInListTab: () => {} }));
vi.mock('../../src/obsidian/calendar-store', () => ({ isCalendarEnabled: () => false }));
vi.mock('../../src/view/card-float', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../../src/view/card-float')>();
	return {
		...actual,
		refloatCardPopover: (...args: Parameters<typeof actual.refloatCardPopover>) => {
			refloatCardPopoverSpy(...args);
			actual.refloatCardPopover(...args);
		},
	};
});

vi.stubGlobal(
	'ResizeObserver',
	class {
		observe() {}
		unobserve() {}
		disconnect() {}
	},
);

const { ListBlock } = await import('../../src/view/list-block');
const { openBlockCard } = await import('../../src/view/block-card');
const { openBlockField } = await import('../../src/view/block-fields');

const LIST_TEXT = '---\nprincelists: true\n---\n- [ ] Buy milk\n- [ ] Walk dog\n';

type GlobalWin = Window & typeof globalThis;

const migrationCallbacks = new WeakMap<HTMLElement, Set<(win: Window) => void>>();

const activeBlocks: Array<InstanceType<typeof ListBlock>> = [];
let restoreMigrate: (() => void) | null = null;

beforeEach(() => {
	vi.clearAllMocks();
	document.body.replaceChildren();
	const spy = vi.spyOn(HTMLElement.prototype, 'onWindowMigrated').mockImplementation(function (
		this: HTMLElement,
		callback: (win: Window) => void,
	) {
		let set = migrationCallbacks.get(this);
		if (!set) {
			set = new Set();
			migrationCallbacks.set(this, set);
		}
		set.add(callback);
		return () => {
			set?.delete(callback);
		};
	});
	restoreMigrate = () => spy.mockRestore();
});

afterEach(() => {
	for (const block of activeBlocks.splice(0)) block.unload();
	restoreMigrate?.();
	restoreMigrate = null;
});

async function flushAsync(): Promise<void> {
	for (let i = 0; i < 6; i++) await Promise.resolve();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

function makePointerDown(win: GlobalWin): Event {
	const evt = new win.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
	Object.defineProperty(evt, 'isPrimary', { value: true });
	return evt;
}

function makeApp(disk = { value: LIST_TEXT }): App {
	const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
	return {
		vault: {
			on: () => ({}),
			cachedRead: vi.fn(async () => disk.value),
			read: vi.fn(async () => disk.value),
			process: vi.fn(async (_f: TFile, fn: (data: string) => string) => {
				disk.value = fn(disk.value);
				return disk.value;
			}),
		},
		metadataCache: { on: () => ({}), getFirstLinkpathDest: () => file },
		workspace: { on: () => ({}) },
	} as unknown as App;
}

async function mountBlock(parent: HTMLElement, app = makeApp()): Promise<{ block: InstanceType<typeof ListBlock>; container: HTMLElement }> {
	const archiveDelay = { ms: 24 * 60 * 60 * 1000, onChange: () => ({}) } as unknown as ArchiveDelay;
	const overdueLook = {
		style: { label: 'relative', overdueColor: 'none', todayColor: 'none', upcomingColor: 'none', starColor: 'none', tagColor: 'none', defaultReminderTime: '09:00' },
		onChange: () => ({}),
	} as unknown as OverdueLook;
	const container = parent.appendChild(parent.ownerDocument.createElement('div'));
	const block = new ListBlock(app, container, '[[Groceries]]', 'Note.md', archiveDelay, overdueLook);
	activeBlocks.push(block);
	block.onload();
	await flushAsync();
	return { block, container };
}

function makeSecondWindow(): { secondWin: GlobalWin; secondDoc: Document } {
	const iframe = document.body.appendChild(document.createElement('iframe'));
	const secondWin = iframe.contentWindow as GlobalWin;
	const secondDoc = iframe.contentDocument!;
	Object.assign(secondWin, {
		ResizeObserver: class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	});
	Object.defineProperty(secondWin.Event.prototype, 'targetNode', {
		configurable: true,
		get(this: Event) {
			return this.target instanceof secondWin.Node || this.target instanceof Node ? this.target : null;
		},
	});
	return { secondWin, secondDoc };
}

function migrateBlock(block: InstanceType<typeof ListBlock>, movedEl: HTMLElement, targetDoc: Document, targetWin: Window): void {
	targetDoc.body.appendChild(movedEl);
	for (const el of [movedEl, block.containerEl, block.contentEl]) {
		for (const cb of migrationCallbacks.get(el) ?? []) cb(targetWin);
	}
}

describe('ListBlock window migration (#660)', () => {
	test('outside pointerdown follows window migration and migrating back without duplicating listeners', async () => {
		const { block, container } = await mountBlock(document.body);
		const { secondWin, secondDoc } = makeSecondWindow();

		migrateBlock(block, container, secondDoc, secondWin);

		openBlockCard(block, 3, false);
		expect(block.card).not.toBeNull();

		// Clicking in the first window must NOT close the card in the second window.
		document.body.dispatchEvent(makePointerDown(window));
		expect(block.card).not.toBeNull();

		// Clicking outside the block in the second window MUST close the card.
		secondDoc.body.dispatchEvent(makePointerDown(secondWin));
		expect(block.card).toBeNull();

		// Migrate back to the first window: first window answers again, second window is ignored.
		migrateBlock(block, container, document, window);

		openBlockCard(block, 3, false);
		expect(block.card).not.toBeNull();

		secondDoc.body.dispatchEvent(makePointerDown(secondWin));
		expect(block.card).not.toBeNull();

		document.body.dispatchEvent(makePointerDown(window));
		expect(block.card).toBeNull();
	});

	test('resize follows window migration and fires once after migrating back', async () => {
		const { block, container } = await mountBlock(document.body);
		const { secondWin, secondDoc } = makeSecondWindow();

		migrateBlock(block, container, secondDoc, secondWin);
		refloatCardPopoverSpy.mockClear();

		window.dispatchEvent(new Event('resize'));
		expect(refloatCardPopoverSpy).not.toHaveBeenCalled();

		secondWin.dispatchEvent(new secondWin.Event('resize'));
		expect(refloatCardPopoverSpy).toHaveBeenCalledTimes(1);

		// Migrate back to the first window: onElementWindow deduplicates so resize fires once.
		migrateBlock(block, container, document, window);
		refloatCardPopoverSpy.mockClear();

		secondWin.dispatchEvent(new secondWin.Event('resize'));
		expect(refloatCardPopoverSpy).not.toHaveBeenCalled();

		window.dispatchEvent(new Event('resize'));
		expect(refloatCardPopoverSpy).toHaveBeenCalledTimes(1);
	});

	test('compact block field mouseup follows window migration', async () => {
		const host = document.body.appendChild(document.createElement('div'));
		host.className = 'princelists-block';
		const { block } = await mountBlock(host);
		expect(block.compact).toBe(true);

		const { secondWin, secondDoc } = makeSecondWindow();
		migrateBlock(block, host, secondDoc, secondWin);

		openBlockField(block, 3, null);
		expect(block.field).not.toBeNull();
		block.field!.pressed = true;

		// Mouseup in the original window must NOT close the field.
		document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
		expect(block.field).not.toBeNull();

		// Mouseup outside the block in the second window MUST close the field.
		secondDoc.body.dispatchEvent(new secondWin.MouseEvent('mouseup', { bubbles: true }));
		expect(block.field).toBeNull();
	});

	test('openCardByDoc stays in sync when a block migrates with an open card', async () => {
		const { block: block1, container: container1 } = await mountBlock(document.body);
		const { secondWin, secondDoc } = makeSecondWindow();
		const { block: block2, container: container2 } = await mountBlock(document.body);
		migrateBlock(block2, container2, secondDoc, secondWin);
		const { block: block3 } = await mountBlock(document.body);

		openBlockCard(block1, 3, false);
		expect(block1.card).not.toBeNull();

		// Move block1 to secondDoc while its card is open.
		migrateBlock(block1, container1, secondDoc, secondWin);
		expect(block1.card).not.toBeNull();

		// Opening a card in block2 (also in secondDoc) must close block1's card.
		openBlockCard(block2, 3, false);
		expect(block1.card).toBeNull();
		expect(block2.card).not.toBeNull();

		// Re-open block1 in secondDoc, then open block3 in the first document: block1 must stay open.
		openBlockCard(block1, 3, false);
		expect(block1.card).not.toBeNull();
		openBlockCard(block3, 3, false);
		expect(block3.card).not.toBeNull();
		expect(block1.card).not.toBeNull();
	});
});
