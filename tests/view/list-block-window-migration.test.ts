// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { ArchiveDelay } from '../../src/obsidian/archive-delay';
import type { OverdueLook } from '../../src/obsidian/overdue-look';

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

const LIST_TEXT = '---\nprincelists: true\n---\n- [ ] Buy milk\n- [ ] Walk dog\n';

type GlobalWin = Window & typeof globalThis;

const migrationCallbacks = new WeakMap<HTMLElement, Set<(win: Window) => void>>();

let activeBlock: InstanceType<typeof ListBlock> | null = null;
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
	activeBlock?.unload();
	activeBlock = null;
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

describe('ListBlock window migration (#660)', () => {
	test('after moving to a second window, an outside press there closes the card and a press in the first window does not', async () => {
		const disk = { value: LIST_TEXT };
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
			metadataCache: { on: () => ({}), getFirstLinkpathDest: () => file },
			workspace: { on: () => ({}) },
		} as unknown as App;
		const archiveDelay = { ms: 24 * 60 * 60 * 1000, onChange: () => ({}) } as unknown as ArchiveDelay;
		const overdueLook = {
			style: { label: 'relative', overdueColor: 'none', todayColor: 'none', upcomingColor: 'none', starColor: 'none', tagColor: 'none', defaultReminderTime: '09:00' },
			onChange: () => ({}),
		} as unknown as OverdueLook;

		const container = document.body.appendChild(document.createElement('div'));
		const block = new ListBlock(app, container, '[[Groceries]]', 'Note.md', archiveDelay, overdueLook);
		activeBlock = block;
		block.onload();
		await flushAsync();

		// Create a second document/window via an iframe.
		const iframe = document.body.appendChild(document.createElement('iframe'));
		const secondWin = iframe.contentWindow as GlobalWin;
		const secondDoc = iframe.contentDocument!;
		// Install the same ResizeObserver and targetNode helpers on the second window's prototypes.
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

		// Migrate the block's container to the second document and fire onWindowMigrated callbacks.
		secondDoc.body.appendChild(container);
		for (const el of [container, block.contentEl]) {
			for (const cb of migrationCallbacks.get(el) ?? []) cb(secondWin);
		}

		openBlockCard(block, 3, false);
		expect(block.card).not.toBeNull();

		// Clicking in the first window must NOT close the card in the second window.
		document.body.dispatchEvent(makePointerDown(window));
		expect(block.card).not.toBeNull();

		// Clicking outside the block in the second window MUST close the card.
		secondDoc.body.dispatchEvent(makePointerDown(secondWin));
		expect(block.card).toBeNull();
	});
});
