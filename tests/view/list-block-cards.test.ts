// @vitest-environment jsdom
import './obsidian-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { ArchiveDelay } from '../../src/obsidian/archive-delay';
import type { OverdueLook } from '../../src/obsidian/overdue-look';

const { applyNotesFormat, openItemInListTab } = vi.hoisted(() => ({
	applyNotesFormat: vi.fn(),
	openItemInListTab: vi.fn(),
}));

let holdDebounce = false;
let pendingDebounced: (() => void) | null = null;

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false, isPhone: false },
	getLinkpath: (link: string) => link,
	getLanguage: () => 'en',
	setIcon: () => {},
	setTooltip: () => {},
	debounce: (fn: () => void) => {
		const wrapped = () => {
			if (holdDebounce) pendingDebounced = fn;
			else fn();
		};
		return Object.assign(wrapped, {
			cancel: () => {
				if (pendingDebounced === fn) pendingDebounced = null;
			},
		});
	},
	Keymap: {
		isModifier: (evt: MouseEvent | KeyboardEvent, mod: string) =>
			mod === 'Mod' ? evt.metaKey || evt.ctrlKey : mod === 'Shift' ? evt.shiftKey : false,
	},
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
	showNotesEditor: () => null,
	lockNotesEditor: () => {},
}));
vi.mock('../../src/view/notes-keys', () => ({ applyNotesFormat }));
vi.mock('../../src/view/open-item', () => ({ openItemInListTab }));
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
const { drawBlockContent } = await import('../../src/view/block-draw');
const { addBlockCardItem, closeBlockCard, handleBlockCardClick, openBlockCard, syncOpenBlockCard } = await import('../../src/view/block-card');
const { openBlockHeadingField } = await import('../../src/view/block-heading');
const { closeCardForSelection, extendSelection, selectRow } = await import('../../src/view/select');

const LIST_TEXT = '---\nprincelists: true\n---\n- [ ] Buy milk\n- [ ] Walk dog\n';

beforeEach(() => {
	vi.clearAllMocks();
	holdDebounce = false;
	pendingDebounced = null;
	document.body.replaceChildren();
});

function makeApp(diskText: { value: string }, file: TFile, processImpl?: (f: TFile, fn: (data: string) => string) => Promise<string>) {
	return {
		vault: {
			on: () => ({}),
			cachedRead: vi.fn(async () => diskText.value),
			read: vi.fn(async () => diskText.value),
			process: vi.fn(
				processImpl ??
					(async (_f: TFile, fn: (data: string) => string) => {
						diskText.value = fn(diskText.value);
						return diskText.value;
					}),
			),
		},
		metadataCache: {
			on: () => ({}),
			getFirstLinkpathDest: () => file,
		},
		workspace: {
			on: () => ({}),
		},
	} as unknown as App;
}

function makeBlock(container: HTMLElement, app: App) {
	const archiveDelay = { ms: 24 * 60 * 60 * 1000, onChange: () => ({}) } as unknown as ArchiveDelay;
	const overdueLook = {
		style: { label: 'relative', overdueColor: 'none', todayColor: 'none', upcomingColor: 'none', starColor: 'none', tagColor: 'none', defaultReminderTime: '09:00' },
		onChange: () => ({}),
	} as unknown as OverdueLook;
	const block = new ListBlock(app, container, '[[Groceries]]', 'Note.md', archiveDelay, overdueLook);
	block.onload();
	return block;
}

describe('ListBlock compact mode detection', () => {
	test('top-level block is not compact, while blocks inside .princelists-content or .princelists-block are compact', () => {
		const disk = { value: LIST_TEXT };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		const app = makeApp(disk, file);

		const topContainer = document.body.appendChild(document.createElement('div'));
		const topBlock = makeBlock(topContainer, app);
		expect(topBlock.compact).toBe(false);

		const listViewEl = document.body.appendChild(document.createElement('div'));
		listViewEl.classList.add('princelists-content');
		const inListView = makeBlock(listViewEl.appendChild(document.createElement('div')), app);
		expect(inListView.compact).toBe(true);

		const nestedContainer = topBlock.contentEl.appendChild(document.createElement('div'));
		const inTopBlock = makeBlock(nestedContainer, app);
		expect(inTopBlock.compact).toBe(true);
	});
});

describe('ListBlock.save() serialization', () => {
	test('serializes overlapping saves so newer typing is not dropped', async () => {
		const disk = { value: LIST_TEXT };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		let releaseFirst!: () => void;
		let callCount = 0;
		const app = makeApp(disk, file, async (_f, fn) => {
			callCount++;
			if (callCount === 1) {
				await new Promise<void>((resolve) => {
					releaseFirst = resolve;
				});
			}
			disk.value = fn(disk.value);
			return disk.value;
		});

		const container = document.body.appendChild(document.createElement('div'));
		const block = makeBlock(container, app);
		await Promise.resolve();
		await Promise.resolve();

		block.editing.text = LIST_TEXT.replace('Buy milk', 'Buy oat milk');
		const firstSave = block.save();
		await Promise.resolve();
		block.editing.text = LIST_TEXT.replace('Buy milk', 'Buy oat milk and eggs');
		const secondSave = block.save();

		releaseFirst();
		await Promise.all([firstSave, secondSave]);

		expect(disk.value).toContain('Buy oat milk and eggs');
	});
});

describe('drawBlockContent focus preservation & nested isolation', () => {
	test('keeps openCard.el mounted and focused across redraws', async () => {
		const disk = { value: LIST_TEXT };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		const app = makeApp(disk, file);
		const container = document.body.appendChild(document.createElement('div'));
		const block = makeBlock(container, app);
		await Promise.resolve();
		await Promise.resolve();

		const cardEl = document.createElement('li');
		cardEl.classList.add('princelists-item', 'princelists-card');
		const checkbox = cardEl.appendChild(document.createElement('input'));
		checkbox.type = 'checkbox';
		checkbox.classList.add('princelists-checkbox');
		const titleInput = cardEl.appendChild(document.createElement('textarea'));
		titleInput.classList.add('princelists-card-title');
		block.editing.open(3);
		block.card = { el: cardEl, editor: null, inserted: null, lostAt: null };
		block.rowsEl.append(cardEl);
		titleInput.focus();
		expect(document.activeElement).toBe(titleInput);

		drawBlockContent(block, block.contentEl, file, null, [
			{ heading: null, collapsed: false, rows: [{ kind: 'item', titleLine: 3, title: 'Buy milk', label: 'Buy milk', done: false, archived: false, starred: false, when: null, tags: [], tailTags: [], repeats: false, reminder: null }] },
		]);

		expect(block.contentEl.contains(cardEl)).toBe(true);
		expect(document.activeElement).toBe(titleInput);
	});

	test('ignores clicks originating inside a nested .princelists-block', () => {
		const disk = { value: LIST_TEXT };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		const app = makeApp(disk, file);
		const container = document.body.appendChild(document.createElement('div'));
		const block = makeBlock(container, app);

		const cardEl = block.contentEl.appendChild(document.createElement('li'));
		cardEl.classList.add('princelists-item', 'princelists-card');
		block.card = { el: cardEl, editor: null, inserted: null, lostAt: null };

		const nestedBlock = cardEl.appendChild(document.createElement('div'));
		nestedBlock.classList.add('princelists-block');
		const nestedCheckbox = nestedBlock.appendChild(document.createElement('input'));
		nestedCheckbox.type = 'checkbox';
		nestedCheckbox.classList.add('princelists-checkbox');

		const handled = handleBlockCardClick(block, new MouseEvent('click', { bubbles: true }), nestedCheckbox);
		expect(handled).toBe(false);
	});

	test('syncOpenBlockCard closes an earlier block card in the same document', () => {
		const disk = { value: LIST_TEXT };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		const app = makeApp(disk, file);

		const blockA = makeBlock(document.body.appendChild(document.createElement('div')), app);
		const blockB = makeBlock(document.body.appendChild(document.createElement('div')), app);

		blockA.card = { el: document.createElement('li'), editor: null, inserted: null, lostAt: null };
		syncOpenBlockCard(blockA);
		expect(blockA.card).not.toBeNull();

		blockB.card = { el: document.createElement('li'), editor: null, inserted: null, lostAt: null };
		syncOpenBlockCard(blockB);
		expect(blockA.card).toBeNull();
		expect(blockB.card).not.toBeNull();
	});
});

async function flushAsync(): Promise<void> {
	for (let i = 0; i < 6; i++) await Promise.resolve();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('block card title editing', () => {
	test('typing in an open card title updates the text, survives blur, and saves to the file', async () => {
		const disk = { value: LIST_TEXT };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		const app = makeApp(disk, file);
		const container = document.body.appendChild(document.createElement('div'));
		const block = makeBlock(container, app);
		await flushAsync();

		openBlockCard(block, 4, true);
		const title = block.card?.el.querySelector<HTMLTextAreaElement>('.princelists-card-title');
		expect(title).not.toBeNull();
		expect(document.activeElement).toBe(title);

		title!.value = 'Walk dog twice';
		title!.dispatchEvent(new Event('input', { bubbles: true }));
		expect(block.editing.text).toContain('- [ ] Walk dog twice');

		title!.blur();
		expect(title!.value).toBe('Walk dog twice');

		closeBlockCard(block);
		await flushAsync();
		expect(disk.value).toContain('- [ ] Walk dog twice');
	});

	test('typing after focusing the title of a card opened without focusTitle saves to the file', async () => {
		const disk = { value: LIST_TEXT };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		const app = makeApp(disk, file);
		const container = document.body.appendChild(document.createElement('div'));
		const block = makeBlock(container, app);
		await flushAsync();

		openBlockCard(block, 4, false);
		const title = block.card?.el.querySelector<HTMLTextAreaElement>('.princelists-card-title');
		expect(title).not.toBeNull();

		title!.focus();
		title!.value = 'Walk dog now';
		title!.dispatchEvent(new Event('input', { bubbles: true }));
		closeBlockCard(block);
		await flushAsync();

		expect(block.editing.text).toContain('- [ ] Walk dog now');
		expect(disk.value).toContain('- [ ] Walk dog now');
	});

	test('a new item from + keeps its typed title when the card closes on Enter', async () => {
		const disk = { value: LIST_TEXT };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		const app = makeApp(disk, file);
		const container = document.body.appendChild(document.createElement('div'));
		const block = makeBlock(container, app);
		await flushAsync();

		addBlockCardItem(block, 'first');
		await flushAsync();

		const title = block.card?.el.querySelector<HTMLTextAreaElement>('.princelists-card-title');
		expect(title).not.toBeNull();
		expect(document.activeElement).toBe(title);

		title!.value = 'Feed cat';
		title!.dispatchEvent(new Event('input', { bubbles: true }));
		title!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await flushAsync();

		expect(block.card).toBeNull();
		expect(block.editing.text).toContain('- [ ] Feed cat');
		expect(disk.value).toContain('- [ ] Feed cat');
	});

	test('prevents cross-field historyUndo/historyRedo beforeinput aimed at the title while another field has focus (#658)', async () => {
		const disk = { value: LIST_TEXT };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		const app = makeApp(disk, file);
		const container = document.body.appendChild(document.createElement('div'));
		const block = makeBlock(container, app);
		await flushAsync();

		openBlockCard(block, 4, true);
		const title = block.card?.el.querySelector<HTMLTextAreaElement>('.princelists-card-title');
		expect(title).not.toBeNull();

		const otherInput = block.card!.el.appendChild(document.createElement('input'));
		otherInput.focus();
		expect(document.activeElement).toBe(otherInput);

		for (const inputType of ['historyUndo', 'historyRedo'] as const) {
			const evt = new Event('beforeinput', { bubbles: true, cancelable: true });
			Object.defineProperty(evt, 'inputType', { value: inputType });
			title!.dispatchEvent(evt);
			expect(evt.defaultPrevented, inputType).toBe(true);
		}

		// History event targeting the focused input itself is still allowed through.
		const ownEvt = new Event('beforeinput', { bubbles: true, cancelable: true });
		Object.defineProperty(ownEvt, 'inputType', { value: 'historyUndo' });
		otherInput.dispatchEvent(ownEvt);
		expect(ownEvt.defaultPrevented).toBe(false);
	});
});

describe('block heading editing', () => {
	test('pasting a heading name with a line break flattens to one line and saves on Enter (#662)', async () => {
		const disk = { value: `${LIST_TEXT}\n## Later\n- [ ] Call mom\n` };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		const app = makeApp(disk, file);
		const container = document.body.appendChild(document.createElement('div'));
		const block = makeBlock(container, app);
		await flushAsync();

		openBlockHeadingField(block, 6);
		const field = block.headingField?.el;
		expect(field).toBeDefined();

		field!.value = 'Later\n- [ ] sneaked in';
		field!.dispatchEvent(new Event('input', { bubbles: true }));
		expect(field!.value).toBe('Later - [ ] sneaked in');

		field!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		await flushAsync();

		expect(block.headingField).toBeNull();
		expect(disk.value).toContain('## Later - [ ] sneaked in');
	});
});

describe('block card flushes unsaved typing on every close path', () => {
	async function setupWithUnsavedTitle(typed: string) {
		holdDebounce = true;
		const disk = { value: LIST_TEXT };
		const file = { path: 'Groceries.md', basename: 'Groceries', extension: 'md', parent: { path: '' } } as unknown as TFile;
		const app = makeApp(disk, file);
		const container = document.body.appendChild(document.createElement('div'));
		const block = makeBlock(container, app);
		await flushAsync();

		openBlockCard(block, 3, true);
		const title = block.card?.el.querySelector<HTMLTextAreaElement>('.princelists-card-title');
		expect(title).not.toBeNull();
		title!.value = typed;
		title!.dispatchEvent(new Event('input', { bubbles: true }));
		// Debounced save is held, so disk still has the old text before the card closes.
		expect(pendingDebounced).not.toBeNull();
		expect(disk.value).not.toContain(typed);
		return { block, disk };
	}

	test('Cmd+click on another row flushes unsaved typing immediately', async () => {
		const { block, disk } = await setupWithUnsavedTitle('Buy oat milk');
		const secondRow = block.rowsEl.querySelector<HTMLElement>('.princelists-item[data-princelists-line="4"]');
		expect(secondRow).not.toBeNull();

		secondRow!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }));
		await flushAsync();

		expect(block.card).toBeNull();
		expect(block.selecting).toBe(true);
		expect(pendingDebounced).toBeNull();
		expect(disk.value).toContain('- [ ] Buy oat milk');

		block.rereadText(`${disk.value}- [ ] Call mom\n`);
		expect(block.editing.text).toContain('- [ ] Buy oat milk');
		expect(block.editing.text).toContain('- [ ] Call mom');
	});

	test('Shift+click on another row flushes unsaved typing immediately', async () => {
		const { block, disk } = await setupWithUnsavedTitle('Buy oat milk');
		const secondRow = block.rowsEl.querySelector<HTMLElement>('.princelists-item[data-princelists-line="4"]');
		expect(secondRow).not.toBeNull();

		secondRow!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
		await flushAsync();

		expect(block.card).toBeNull();
		expect(block.selecting).toBe(true);
		expect(pendingDebounced).toBeNull();
		expect(disk.value).toContain('- [ ] Buy oat milk');

		block.rereadText(`${disk.value}- [ ] Call mom\n`);
		expect(block.editing.text).toContain('- [ ] Buy oat milk');
		expect(block.editing.text).toContain('- [ ] Call mom');
	});

	test('closeBlockCard, extendSelection, selectRow, closeCardForSelection, and drag beforeLift each flush unsaved typing', async () => {
		const cases: Array<{ name: string; trigger: (block: InstanceType<typeof ListBlock>) => void }> = [
			{ name: 'closeBlockCard', trigger: (block) => closeBlockCard(block) },
			{ name: 'extendSelection', trigger: (block) => void extendSelection(block, 1) },
			{ name: 'selectRow', trigger: (block) => selectRow(block, 4) },
			{ name: 'closeCardForSelection', trigger: (block) => void closeCardForSelection(block) },
			{ name: 'beforeLift', trigger: (block) => block.dragHost().beforeLift() },
		];

		for (const { name, trigger } of cases) {
			document.body.replaceChildren();
			const typed = `Buy milk (${name})`;
			const { block, disk } = await setupWithUnsavedTitle(typed);
			trigger(block);
			await flushAsync();
			expect(block.card, name).toBeNull();
			expect(pendingDebounced, name).toBeNull();
			expect(disk.value, name).toContain(`- [ ] ${typed}`);
		}
	});
});
