export const CARD_ANIMATING_CLASS = 'princelists-card-animating';
export const CARD_HOLDING_CLASS = 'princelists-card-holding';
export const ROW_CLOSING_CLASS = 'princelists-row-closing';
export const GALLERY_MODAL_OPEN_CLASS = 'princelists-gallery-modal-open';
export const CARD_OPEN_DURATION_MS = 160;
export const CARD_CLOSE_DURATION_MS = 140;
export const CARD_EASING = 'cubic-bezier(0.2, 0, 0, 1)';
const GALLERY_EXIT_FAILSAFE_MS = 300;
const IMAGE_WAIT_MS = 80;
const HOLD_HEIGHT_PROP = '--princelists-card-hold-height';
const NOTES_FROZEN_HEIGHT_PROP = '--princelists-notes-frozen-height';
const REVEAL_SELECTORS = ['.princelists-card-notes', '.princelists-card-tools', '.princelists-card-reminder-note'];

export interface CardCloseSnapshot {
	height: number;
	marginBottom: string;
	backgroundColor: string;
	boxShadow: string;
}

/** Whether the element's window asks for reduced motion. */
export function prefersReducedMotion(el: HTMLElement): boolean {
	const win = el.win;
	return typeof win?.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function cardHeaderHeight(cardEl: HTMLElement, style: CSSStyleDeclaration): number {
	const paddingTop = Number.parseFloat(style.paddingTop) || 0;
	const borderTop = Number.parseFloat(style.borderTopWidth) || 0;
	const borderBottom = Number.parseFloat(style.borderBottomWidth) || 0;
	const title = cardEl.querySelector<HTMLElement>('.princelists-card-title');
	const titleHeight = title ? title.getBoundingClientRect().height : 0;
	if (titleHeight <= 0) return 0;
	return borderTop + paddingTop + titleHeight + paddingTop + borderBottom;
}

function pendingCardImages(cardEl: HTMLElement): HTMLImageElement[] {
	const images = Array.from(cardEl.querySelectorAll<HTMLImageElement>('img'));
	return images.filter((img) => Boolean(img.getAttribute('src')) && !img.complete);
}

function waitForImages(win: Window, images: readonly HTMLImageElement[], timeoutMs: number): Promise<void> {
	return new Promise<void>((resolve) => {
		let settled = false;
		let remaining = images.length;
		const cleanups: Array<() => void> = [];
		const finish = (): void => {
			if (settled) return;
			settled = true;
			win.clearTimeout(timer);
			for (const cleanup of cleanups) cleanup();
			resolve();
		};
		const oneDone = (): void => {
			remaining--;
			if (remaining <= 0) finish();
		};
		const timer = win.setTimeout(finish, timeoutMs);
		for (const img of images) {
			if (img.complete) {
				oneDone();
				continue;
			}
			const onLoad = (): void => {
				if (typeof img.decode === 'function') {
					void img.decode().then(oneDone, oneDone);
				} else {
					oneDone();
				}
			};
			const onError = (): void => oneDone();
			img.addEventListener('load', onLoad, { once: true });
			img.addEventListener('error', onError, { once: true });
			cleanups.push(() => {
				img.removeEventListener('load', onLoad);
				img.removeEventListener('error', onError);
			});
		}
	});
}

function clearHoldStyles(cardEl: HTMLElement): void {
	cardEl.removeClass(CARD_HOLDING_CLASS);
	cardEl.setCssProps({ [HOLD_HEIGHT_PROP]: '' });
}

function runCardOpenAnimation(cardEl: HTMLElement, fromHeight: number): void {
	clearHoldStyles(cardEl);
	if (!cardEl.isConnected || typeof cardEl.animate !== 'function' || prefersReducedMotion(cardEl)) {
		cardEl.removeClass(CARD_ANIMATING_CLASS);
		return;
	}
	const toHeight = cardEl.getBoundingClientRect().height;
	if (toHeight <= 0) {
		cardEl.removeClass(CARD_ANIMATING_CLASS);
		return;
	}

	const style = cardEl.win.getComputedStyle(cardEl);
	const startHeight = fromHeight > 0 ? fromHeight : Math.min(cardHeaderHeight(cardEl, style), toHeight);
	if (Math.abs(toHeight - startHeight) < 1) {
		cardEl.removeClass(CARD_ANIMATING_CLASS);
		return;
	}

	const toMarginBottom = style.marginBottom || '0px';
	const toBoxShadow = style.boxShadow && style.boxShadow !== 'none' ? style.boxShadow : 'none';
	const toBorderColor = style.borderTopColor || 'transparent';

	const from: Keyframe = {
		height: `${startHeight}px`,
		marginBottom: '0px',
		borderColor: 'transparent',
		boxShadow: 'none',
	};
	const to: Keyframe = {
		height: `${toHeight}px`,
		marginBottom: toMarginBottom,
		borderColor: toBorderColor,
		boxShadow: toBoxShadow,
	};

	cardEl.addClass(CARD_ANIMATING_CLASS);
	const cleanup = (): void => {
		cardEl.removeClass(CARD_ANIMATING_CLASS);
	};
	const anim = cardEl.animate([from, to], { duration: CARD_OPEN_DURATION_MS, easing: CARD_EASING });
	void anim.finished.then(cleanup, cleanup);

	for (const selector of REVEAL_SELECTORS) {
		const part = cardEl.querySelector<HTMLElement>(selector);
		if (part && typeof part.animate === 'function') {
			part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CARD_OPEN_DURATION_MS, easing: CARD_EASING });
		}
	}
}

/** Smoothly expands an inline card from `fromHeight` (or its title-row height for a new item) to its natural height. */
export function animateCardOpen(cardEl: HTMLElement, fromHeight: number): void {
	if (!cardEl.isConnected || typeof cardEl.animate !== 'function' || prefersReducedMotion(cardEl)) return;
	const pending = pendingCardImages(cardEl);
	if (pending.length === 0) {
		runCardOpenAnimation(cardEl, fromHeight);
		return;
	}
	const style = cardEl.win.getComputedStyle(cardEl);
	const holdHeight = fromHeight > 0 ? fromHeight : cardHeaderHeight(cardEl, style);
	cardEl.addClass(CARD_ANIMATING_CLASS, CARD_HOLDING_CLASS);
	if (holdHeight > 0) cardEl.setCssProps({ [HOLD_HEIGHT_PROP]: `${holdHeight}px` });
	void waitForImages(cardEl.win, pending, IMAGE_WAIT_MS).then(() => {
		runCardOpenAnimation(cardEl, fromHeight);
	});
}

/** Captures an inline card's geometry and surface styles before it is replaced by its closed row. */
export function captureCardClose(cardEl: HTMLElement): CardCloseSnapshot | null {
	if (!cardEl.isConnected || typeof cardEl.animate !== 'function' || prefersReducedMotion(cardEl)) return null;
	const height = cardEl.getBoundingClientRect().height;
	if (height <= 0) return null;
	const style = cardEl.win.getComputedStyle(cardEl);
	return {
		height,
		marginBottom: style.marginBottom || '0px',
		backgroundColor: style.backgroundColor || 'transparent',
		boxShadow: style.boxShadow && style.boxShadow !== 'none' ? style.boxShadow : 'none',
	};
}

/** Smoothly collapses a closed row from the card's captured height and surface back to its resting row height. */
export function animateRowClose(rowEl: HTMLElement, from: CardCloseSnapshot | null): void {
	if (!from || !rowEl.isConnected || typeof rowEl.animate !== 'function' || prefersReducedMotion(rowEl)) return;
	const toHeight = rowEl.getBoundingClientRect().height;
	if (toHeight <= 0 || Math.abs(from.height - toHeight) < 1) return;

	const style = rowEl.win.getComputedStyle(rowEl);
	const toMarginBottom = style.marginBottom || '0px';
	const toBackgroundColor = style.backgroundColor || 'transparent';

	rowEl.addClass(ROW_CLOSING_CLASS);
	const cleanup = (): void => {
		rowEl.removeClass(ROW_CLOSING_CLASS);
	};
	const anim = rowEl.animate(
		[
			{
				height: `${from.height}px`,
				marginBottom: from.marginBottom,
				backgroundColor: from.backgroundColor,
				boxShadow: from.boxShadow,
			},
			{
				height: `${toHeight}px`,
				marginBottom: toMarginBottom,
				backgroundColor: toBackgroundColor,
				boxShadow: 'none',
			},
		],
		{ duration: CARD_CLOSE_DURATION_MS, easing: CARD_EASING },
	);
	void anim.finished.then(cleanup, cleanup);
}

/** Locks the gallery card's notes height before destroying CodeMirror so the dialog keeps its size while fading out. */
export function freezeGalleryNotesHeight(cardEl: HTMLElement): void {
	const notes = cardEl.querySelector<HTMLElement>('.princelists-card-notes');
	if (!notes) return;
	const height = notes.getBoundingClientRect().height;
	if (height > 0) notes.setCssProps({ [NOTES_FROZEN_HEIGHT_PROP]: `${height}px` });
}

function syncGalleryModalOpenClass(contentEl: HTMLElement | null): void {
	if (!contentEl) return;
	if (!contentEl.querySelector('.princelists-gallery-overlay')) {
		contentEl.removeClass(GALLERY_MODAL_OPEN_CLASS);
	}
}

/** Removes a gallery overlay immediately and clears `GALLERY_MODAL_OPEN_CLASS` if no overlays remain. */
export function removeGalleryOverlay(overlay: HTMLElement | null | undefined): void {
	if (!overlay) return;
	const parent = overlay.parentElement;
	overlay.remove();
	syncGalleryModalOpenClass(parent);
}

/** Removes any gallery modal overlays still playing an exit transition inside `contentEl`. */
export function clearClosingGalleryOverlays(contentEl: HTMLElement | undefined): void {
	if (!contentEl) return;
	for (const overlay of contentEl.querySelectorAll('.princelists-gallery-overlay[data-closing]')) {
		overlay.remove();
	}
	syncGalleryModalOpenClass(contentEl);
}

/** Plays the gallery modal exit transition (`[data-closing]`) and removes the overlay once done, or immediately when no transition runs. */
export function animateGalleryOverlayClose(overlay: HTMLElement): void {
	const parent = overlay.parentElement;
	if (!overlay.isConnected || prefersReducedMotion(overlay)) {
		overlay.remove();
		syncGalleryModalOpenClass(parent);
		return;
	}
	const active = overlay.ownerDocument.activeElement;
	if (active && overlay.contains(active) && 'blur' in active && typeof (active as HTMLElement).blur === 'function') {
		(active as HTMLElement).blur();
	}
	overlay.setAttribute('inert', '');
	overlay.setAttribute('aria-hidden', 'true');
	overlay.setAttribute('data-closing', '');

	const dialog = overlay.querySelector<HTMLElement>('.princelists-gallery-dialog');
	const animations = [
		...(typeof overlay.getAnimations === 'function' ? overlay.getAnimations() : []),
		...(dialog && typeof dialog.getAnimations === 'function' ? dialog.getAnimations() : []),
	];
	if (animations.length === 0) {
		overlay.remove();
		syncGalleryModalOpenClass(parent);
		return;
	}

	const win = overlay.win;
	let timer: number | null = null;
	const remove = (): void => {
		if (timer !== null) {
			win.clearTimeout(timer);
			timer = null;
		}
		overlay.remove();
		syncGalleryModalOpenClass(parent);
	};
	void Promise.race([
		Promise.allSettled(animations.map((animation) => animation.finished)),
		new Promise<void>((resolve) => {
			timer = win.setTimeout(resolve, GALLERY_EXIT_FAILSAFE_MS);
		}),
	]).then(remove, remove);
}
