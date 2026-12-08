// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import type { CardHost } from '../../src/view/card-host';

const { openedModals } = vi.hoisted(() => ({
	openedModals: [] as unknown[],
}));

vi.mock('obsidian', () => ({
	Modal: class {
		modalEl = document.body.createDiv({ cls: 'modal' });
		contentEl = this.modalEl.createDiv({ cls: 'modal-content' });
		closed = false;
		open(): void {
			openedModals.push(this);
			(this as unknown as { onOpen(): void }).onOpen();
		}
		close(): void {
			this.closed = true;
			(this as unknown as { onClose(): void }).onClose();
		}
	},
	FuzzySuggestModal: class {
		placeholder = '';
		setPlaceholder(value: string): void {
			this.placeholder = value;
		}
		open(): void {
			openedModals.push(this);
		}
		onClose(): void {}
	},
}));

const { openPictureModal, PICTURE_MODAL_CLASS } = await import('../../src/view/picture-modal');
const { openPictureSwapModal } = await import('../../src/view/picture-swap-modal');

describe('picture modals', () => {
	afterEach(() => {
		openedModals.length = 0;
		document.body.empty();
	});

	test('openPictureModal tracks openModals/activeModals, moves and restores focus, and closes on backdrop click', () => {
		const trigger = document.body.createEl('button');
		trigger.focus();
		const activeModals = new Set<{ close(): void }>();
		const view = { app: {} as App, openModals: 0, activeModals } as unknown as CardHost;

		openPictureModal(view, 'app://vault/photo.png', 'photo.png');
		expect(view.openModals).toBe(1);
		expect(activeModals.size).toBe(1);

		const modal = openedModals[0] as { modalEl: HTMLElement; contentEl: HTMLElement; closed: boolean };
		expect(modal.modalEl.hasClass(PICTURE_MODAL_CLASS)).toBe(true);
		expect(document.activeElement).toBe(modal.modalEl);
		const img = modal.contentEl.querySelector('img')!;
		const stage = img.parentElement!;

		img.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(modal.closed).toBe(false);

		stage.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(modal.closed).toBe(true);
		expect(view.openModals).toBe(0);
		expect(activeModals.size).toBe(0);
		expect(document.activeElement).toBe(trigger);
	});

	test('openPictureSwapModal filters to vault pictures sorted by newest mtime and tracks openModals', () => {
		const files = [
			{ path: 'note.md', extension: 'md', stat: { mtime: 300 } },
			{ path: 'old.png', extension: 'png', stat: { mtime: 100 } },
			{ path: 'new.JPG', extension: 'JPG', stat: { mtime: 200 } },
		] as unknown as TFile[];
		const activeModals = new Set<{ close(): void }>();
		const view = {
			app: { vault: { getFiles: () => files } } as unknown as App,
			openModals: 0,
			activeModals,
		} as unknown as CardHost;
		const onChoose = vi.fn();

		openPictureSwapModal(view, onChoose);
		expect(view.openModals).toBe(1);
		expect(activeModals.size).toBe(1);

		const modal = openedModals[0] as {
			getItems(): TFile[];
			getItemText(file: TFile): string;
			onChooseItem(file: TFile): void;
			onClose(): void;
		};
		const items = modal.getItems();
		expect(items.map((f) => modal.getItemText(f))).toEqual(['new.JPG', 'old.png']);

		modal.onChooseItem(items[0]!);
		expect(onChoose).toHaveBeenCalledWith(items[0]);

		modal.onClose();
		expect(view.openModals).toBe(0);
		expect(activeModals.size).toBe(0);
	});

	test('openPictureSwapModal sets emptyStateText only when the vault has no images', () => {
		const emptyView = {
			app: { vault: { getFiles: () => [] } } as unknown as App,
			openModals: 0,
			activeModals: new Set(),
		} as unknown as CardHost;
		openPictureSwapModal(emptyView, vi.fn());
		const emptyModal = openedModals[0] as { emptyStateText?: string };
		expect(emptyModal.emptyStateText).toBe('No images in this vault.');

		const nonEmptyView = {
			app: { vault: { getFiles: () => [{ path: 'a.png', extension: 'png', stat: { mtime: 1 } }] } } as unknown as App,
			openModals: 0,
			activeModals: new Set(),
		} as unknown as CardHost;
		openPictureSwapModal(nonEmptyView, vi.fn());
		const nonEmptyModal = openedModals[1] as { emptyStateText?: string };
		expect(nonEmptyModal.emptyStateText).toBeUndefined();
	});
});
