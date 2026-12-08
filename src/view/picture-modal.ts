import { Modal, type App } from 'obsidian';
import type { CardHost } from './card-host';

export const PICTURE_MODAL_CLASS = 'princelists-picture-modal';
const PICTURE_MODAL_HEADER_CLASS = 'princelists-picture-modal-header';
const PICTURE_MODAL_TITLE_CLASS = 'princelists-picture-modal-title';
const PICTURE_MODAL_STAGE_CLASS = 'princelists-picture-modal-stage';
const PICTURE_MODAL_IMG_CLASS = 'princelists-picture-modal-img';

/** Opens a full-viewport lightbox modal displaying the picture at `src` with `title` in its header. */
export function openPictureModal(view: CardHost, src: string, title: string): void {
	const modal = new PictureLightboxModal(view.app, src, title, () => {
		view.activeModals?.delete(modal);
		if (view.openModals !== undefined) view.openModals = Math.max(0, view.openModals - 1);
	});
	view.activeModals?.add(modal);
	if (view.openModals !== undefined) view.openModals++;
	modal.open();
}

class PictureLightboxModal extends Modal {
	private previousFocus: Element | null = null;

	constructor(
		app: App,
		private readonly src: string,
		private readonly title: string,
		private readonly onClosed: () => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.previousFocus = this.modalEl.doc.activeElement;
		this.modalEl.addClass(PICTURE_MODAL_CLASS);
		this.modalEl.setAttr('tabindex', '-1');
		this.modalEl.setAttr('aria-label', this.title || 'Image preview');
		this.contentEl.empty();
		const header = this.contentEl.createDiv({ cls: PICTURE_MODAL_HEADER_CLASS });
		header.createSpan({ cls: PICTURE_MODAL_TITLE_CLASS, text: this.title });

		const stage = this.contentEl.createDiv({ cls: PICTURE_MODAL_STAGE_CLASS });
		stage.createEl('img', {
			cls: PICTURE_MODAL_IMG_CLASS,
			attr: { src: this.src, alt: this.title, draggable: 'false' },
		});
		this.contentEl.addEventListener('click', (evt) => {
			if (evt.target === stage || evt.target === header) this.close();
		});
		this.modalEl.focus({ preventScroll: true });
	}

	override onClose(): void {
		this.contentEl.empty();
		this.onClosed();
		const previous = this.previousFocus;
		this.previousFocus = null;
		if (previous?.instanceOf(HTMLElement) && previous.isConnected) {
			previous.focus({ preventScroll: true });
		}
	}
}
