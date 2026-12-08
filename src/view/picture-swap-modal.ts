import { FuzzySuggestModal, type App, type TFile } from 'obsidian';
import { PICTURE_EXTENSIONS } from '../core/picture';
import type { CardHost } from './card-host';

/** Asks for a vault picture file, most recently modified first, and hands the choice to `onChoose`. */
export function openPictureSwapModal(view: CardHost, onChoose: (file: TFile) => void): void {
	const modal = new PictureSwapModal(view.app, onChoose, () => {
		view.activeModals?.delete(modal);
		if (view.openModals !== undefined) view.openModals = Math.max(0, view.openModals - 1);
	});
	view.activeModals?.add(modal);
	if (view.openModals !== undefined) view.openModals++;
	modal.open();
}

class PictureSwapModal extends FuzzySuggestModal<TFile> {
	private readonly files: TFile[];

	constructor(
		app: App,
		private readonly onChoose: (file: TFile) => void,
		private readonly onClosed: () => void,
	) {
		super(app);
		this.setPlaceholder('Choose an image');
		this.files = app.vault
			.getFiles()
			.filter((file) => PICTURE_EXTENSIONS.includes(file.extension.toLowerCase()))
			.sort((a, b) => b.stat.mtime - a.stat.mtime);
		if (this.files.length === 0) this.emptyStateText = 'No images in this vault.';
	}

	override onClose(): void {
		super.onClose();
		this.onClosed();
	}

	override getItems(): TFile[] {
		return this.files;
	}

	override getItemText(file: TFile): string {
		return file.path;
	}

	override onChooseItem(file: TFile): void {
		this.onChoose(file);
	}
}
