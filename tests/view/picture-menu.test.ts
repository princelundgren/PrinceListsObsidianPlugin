// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TFile } from 'obsidian';
import type { CardHost } from '../../src/view/card-host';

const { menuItems, writePlanned } = vi.hoisted(() => ({
	menuItems: [] as { title: string; onClick?: () => void }[],
	writePlanned: vi.fn(),
}));

vi.mock('obsidian', () => ({
	getFrontMatterInfo: () => ({ exists: false, from: 0, to: 0, contentStart: 0 }),
	getLinkpath: (linktext: string) => linktext.split('|')[0] ?? linktext,
	Notice: class {},
	Platform: { isDesktop: true, isMobile: false },
	Modal: class {},
	AbstractInputSuggest: class {},
	Component: class {},
	FuzzySuggestModal: class {},
	Menu: class {
		addItem(cb: (item: Record<string, unknown>) => void): this {
			const entry: { title: string; onClick?: () => void } = { title: '' };
			const api: Record<string, unknown> = {
				setTitle: (t: string) => {
					entry.title = t;
					return api;
				},
				setIcon: () => api,
				setSection: () => api,
				onClick: (fn: () => void) => {
					entry.onClick = fn;
					return api;
				},
			};
			cb(api);
			menuItems.push(entry);
			return this;
		}
		showAtMouseEvent(): void {}
	},
}));

vi.mock('../../src/view/menu-press', () => ({ showViewMenu: (_view: unknown, _menu: unknown, show: () => void) => show() }));
vi.mock('../../src/view/notes-blocks', () => ({ NOTES_BLOCK_CLASS: 'princelists-notes-block' }));
vi.mock('../../src/view/notes-widgets', () => ({
	NOTES_PICTURE_CLASS: 'princelists-notes-picture',
	drawnPictureColumn: () => 0,
}));
vi.mock('../../src/view/write', () => ({
	CHANGED_ELSEWHERE_NOTICE: 'This list changed elsewhere. Try again.',
	enqueueAt: (_view: unknown, line: number | null, task: (pending: { line: number | null }) => Promise<void>) => void task({ line }),
	writePlanned,
}));

const { showPictureMenu } = await import('../../src/view/picture-menu');

describe('picture-menu deletePicture openModals guard', () => {
	beforeEach(() => {
		menuItems.length = 0;
		writePlanned.mockReset();
		writePlanned.mockResolvedValue({ next: '' });
	});

	afterEach(() => {
		document.body.empty();
	});

	function setUp(promptForDeletion: (file: TFile) => Promise<boolean>) {
		const cardEl = document.body.createEl('li');
		const notesEl = cardEl.createDiv();
		const widget = notesEl.createDiv({ cls: 'princelists-notes-picture' });
		const embed = widget.createSpan({ cls: 'internal-embed image-embed', attr: { src: 'pic.png' } });
		const file = { path: 'pic.png', extension: 'png' } as unknown as TFile;
		const text = '- [ ] Item\n    ![[pic.png]]\n';
		const card = {
			el: cardEl,
			editor: {
				contentDOM: notesEl,
				state: {
					doc: {
						lineAt: () => ({ number: 1, text: '![[pic.png]]' }),
						line: () => ({ text: '![[pic.png]]' }),
						toString: () => '![[pic.png]]',
					},
				},
				posAtDOM: () => 0,
			},
		};
		const view = {
			app: {
				metadataCache: { getFirstLinkpathDest: () => file },
				workspace: { handleLinkContextMenu: () => undefined },
				fileManager: { promptForDeletion },
			},
			card,
			selected: 0,
			sourcePath: 'List.md',
			text,
			editing: { notesPieceRange: () => ({ start: 1, end: 2 }), visitText: () => '![[pic.png]]' },
			lines: () => [
				{ text: '- [ ] Item', ending: '\n' },
				{ text: '    ![[pic.png]]', ending: '\n' },
			],
			outsideChanges: 0,
			openModals: 0,
			render: vi.fn(),
		} as unknown as CardHost;
		return { view, embed };
	}

	test('increments openModals while promptForDeletion is pending and restores it on resolve', async () => {
		let resolvePrompt!: (confirmed: boolean) => void;
		const pending = new Promise<boolean>((resolve) => {
			resolvePrompt = resolve;
		});
		const { view, embed } = setUp(() => pending);

		expect(showPictureMenu(view, new MouseEvent('contextmenu', { cancelable: true }), embed)).toBe(true);
		const del = menuItems.find((item) => item.title === 'Delete image');
		expect(del).toBeDefined();

		del!.onClick!();
		expect(view.openModals).toBe(1);

		resolvePrompt(true);
		await Promise.resolve();
		await Promise.resolve();
		expect(view.openModals).toBe(0);
		expect(writePlanned).toHaveBeenCalledTimes(1);
	});

	test('restores openModals in finally even when promptForDeletion rejects', async () => {
		let rejectPrompt!: (error: Error) => void;
		const pending = new Promise<boolean>((_resolve, reject) => {
			rejectPrompt = reject;
		});
		const { view, embed } = setUp(() => pending);

		expect(showPictureMenu(view, new MouseEvent('contextmenu', { cancelable: true }), embed)).toBe(true);
		const del = menuItems.find((item) => item.title === 'Delete image');
		expect(del).toBeDefined();

		del!.onClick!();
		expect(view.openModals).toBe(1);

		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		try {
			rejectPrompt(new Error('prompt failed'));
			await Promise.resolve();
			await Promise.resolve();
			expect(view.openModals).toBe(0);
			expect(writePlanned).not.toHaveBeenCalled();
		} finally {
			errorSpy.mockRestore();
		}
	});
});
