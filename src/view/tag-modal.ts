import { Modal, type App } from 'obsidian';

/**
 * The card's tags on mobile, in Obsidian's own modal instead of a field beside the card's buttons,
 * where the keyboard leaves it no room for suggestions (the tag filter design, "The card"). `fill`
 * builds the sheet in the modal's content as it opens, and `closed` runs however it closes: its
 * close button, a swipe down, a tap outside it, or Back.
 */
export class TagModal extends Modal {
	constructor(
		app: App,
		private readonly fill: (contentEl: HTMLElement) => void,
		private readonly closed: () => void,
	) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Tags');
		this.fill(this.contentEl);
	}

	override onClose(): void {
		this.contentEl.empty();
		this.closed();
	}
}
