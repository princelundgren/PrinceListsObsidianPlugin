// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { ArchiveDelay } from '../../src/obsidian/archive-delay';
import type { OverdueLook } from '../../src/obsidian/overdue-look';
import { stubReducedMotion } from './reduced-motion';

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

const { ListBlock } = await import('../../src/view/list-block');

const LIST_TEXT = '---\nprincelists: true\n---\n- [ ] A\n- [ ] B\n- [ ] C\n- [ ] D\n';

let activeBlock: InstanceType<typeof ListBlock> | null = null;
let restoreMotion: (() => void) | null = null;

beforeEach(() => {
	vi.clearAllMocks();
	document.body.replaceChildren();
	restoreMotion = stubReducedMotion(true);
});

afterEach(() => {
	try {
		activeBlock?.unload();
	} finally {
		activeBlock = null;
		restoreMotion?.();
		restoreMotion = null;
	}
});

async function flushAsync(): Promise<void> {
	for (let i = 0; i < 6; i++) await Promise.resolve();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

function makePointerEvent(type: string, clientX: number, clientY: number): Event {
	const evt = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY });
	Object.defineProperty(evt, 'pointerType', { value: 'mouse' });
	Object.defineProperty(evt, 'isPrimary', { value: true });
	Object.defineProperty(evt, 'pointerId', { value: 1 });
	return evt;
}

function layoutRows(rowsEl: HTMLElement): HTMLElement[] {
	const rows = Array.from(rowsEl.querySelectorAll<HTMLElement>('.princelists-item'));
	rowsEl.getBoundingClientRect = () => ({ top: 0, bottom: rows.length * 30, left: 0, right: 200, width: 200, height: rows.length * 30, x: 0, y: 0, toJSON: () => ({}) });
	rows.forEach((row, index) => {
		const top = index * 30;
		row.getBoundingClientRect = () => ({ top, bottom: top + 30, left: 0, right: 200, width: 200, height: 30, x: 0, y: top, toJSON: () => ({}) });
	});
	return rows;
}

function dragBelow(source: HTMLElement, target: HTMLElement): void {
	const sourceRect = source.getBoundingClientRect();
	const targetBottom = target.getBoundingClientRect().bottom;
	source.dispatchEvent(makePointerEvent('pointerdown', 20, sourceRect.top + 10));
	window.dispatchEvent(makePointerEvent('pointermove', 20, targetBottom - 2));
	window.dispatchEvent(makePointerEvent('pointerup', 20, targetBottom - 2));
}

function setupBlock() {
	const disk = { value: LIST_TEXT };
	const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
	let holdNextProcess = false;
	let releaseProcess: (() => void) | null = null;
	const app = {
		vault: {
			on: () => ({}),
			cachedRead: vi.fn(async () => disk.value),
			read: vi.fn(async () => disk.value),
			process: vi.fn(async (_f: TFile, fn: (data: string) => string) => {
				disk.value = fn(disk.value);
				if (holdNextProcess) {
					holdNextProcess = false;
					await new Promise<void>((resolve) => {
						releaseProcess = resolve;
					});
				}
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
	return {
		block,
		disk,
		holdNextWrite: () => {
			holdNextProcess = true;
		},
		isWriteHeld: () => releaseProcess !== null,
		releaseHeldWrite: () => {
			expect(releaseProcess).not.toBeNull();
			releaseProcess?.();
			releaseProcess = null;
		},
	};
}

describe('ListBlock row actions while a drop write is in flight (#657)', () => {
	test('ticking B while dragging A below C is still being written ticks B, not C', async () => {
		const { block, disk, holdNextWrite, isWriteHeld, releaseHeldWrite } = setupBlock();
		await flushAsync();

		const [rowA, rowB, rowC] = layoutRows(block.rowsEl);
		holdNextWrite();
		dragBelow(rowA!, rowC!);
		await flushAsync();
		expect(isWriteHeld()).toBe(true);

		// The drop write ran its callback (text is now B, C, A, D) but has not resolved yet.
		const checkboxB = rowB!.querySelector<HTMLInputElement>('.princelists-checkbox');
		checkboxB!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

		releaseHeldWrite();
		await flushAsync();

		const itemLines = disk.value.split('\n').filter((line) => line.startsWith('- ['));
		expect(itemLines).toEqual([expect.stringMatching(/^- \[x\] B/), '- [ ] C', '- [ ] A', '- [ ] D']);
	});

	test('dragging B below D while dragging A below C is still being written moves B, not C', async () => {
		const { block, disk, holdNextWrite, isWriteHeld, releaseHeldWrite } = setupBlock();
		await flushAsync();

		const [rowA, rowB, rowC, rowD] = layoutRows(block.rowsEl);
		holdNextWrite();
		dragBelow(rowA!, rowC!);
		await flushAsync();
		expect(isWriteHeld()).toBe(true);

		// Start a second drag on the row still displaying B before the first write resolves.
		dragBelow(rowB!, rowD!);

		releaseHeldWrite();
		await flushAsync();

		const itemLines = disk.value.split('\n').filter((line) => line.startsWith('- ['));
		expect(itemLines).toEqual(['- [ ] C', '- [ ] A', '- [ ] D', '- [ ] B']);
	});
});
