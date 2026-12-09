// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	animateCardOpen,
	animateGalleryOverlayClose,
	animateRowClose,
	captureCardClose,
	CARD_ANIMATING_CLASS,
	CARD_CLOSE_DURATION_MS,
	CARD_EASING,
	CARD_HOLDING_CLASS,
	CARD_OPEN_DURATION_MS,
	clearClosingGalleryOverlays,
	freezeGalleryNotesHeight,
	ROW_CLOSING_CLASS,
} from '../../src/view/card-animate';

interface MockAnimation {
	keyframes: Keyframe[];
	options: KeyframeAnimationOptions | undefined;
	resolve: () => void;
	reject: () => void;
}

function stubAnimate(el: HTMLElement): MockAnimation[] {
	const calls: MockAnimation[] = [];
	el.animate = (keyframes: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) => {
		let resolve!: () => void;
		let reject!: () => void;
		const finished = new Promise<void>((res, rej) => {
			resolve = res;
			reject = rej;
		});
		calls.push({
			keyframes: Array.isArray(keyframes) ? keyframes : [],
			options: typeof options === 'object' ? options : undefined,
			resolve,
			reject,
		});
		return { finished } as unknown as Animation;
	};
	return calls;
}

function stubHeight(el: HTMLElement, height: number): void {
	el.getBoundingClientRect = () => ({ height, width: 300, top: 0, bottom: height, left: 0, right: 300, x: 0, y: 0, toJSON: () => ({}) });
}

function stubReducedMotion(reduce: boolean): void {
	Object.defineProperty(window, 'matchMedia', {
		configurable: true,
		writable: true,
		value: vi.fn().mockReturnValue({ matches: reduce }),
	});
}

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

describe('animateCardOpen', () => {
	it('expands an existing row to card height, fades inner sections, and cleans up on finish', async () => {
		stubReducedMotion(false);
		const card = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		const notes = card.createDiv({ cls: 'princelists-card-notes' });
		const tools = card.createDiv({ cls: 'princelists-card-tools' });
		const reminder = card.createDiv({ cls: 'princelists-card-reminder-note' });
		stubHeight(card, 180);
		const cardAnims = stubAnimate(card);
		const notesAnims = stubAnimate(notes);
		const toolsAnims = stubAnimate(tools);
		const reminderAnims = stubAnimate(reminder);

		animateCardOpen(card, 36);

		expect(card.hasClass(CARD_ANIMATING_CLASS)).toBe(true);
		expect(cardAnims).toHaveLength(1);
		expect(cardAnims[0]?.options).toEqual({ duration: CARD_OPEN_DURATION_MS, easing: CARD_EASING });
		expect(cardAnims[0]?.keyframes[0]?.height).toBe('36px');
		expect(cardAnims[0]?.keyframes[1]?.height).toBe('180px');
		expect(cardAnims[0]?.keyframes[0]?.opacity).toBeUndefined();
		expect(notesAnims).toHaveLength(1);
		expect(toolsAnims).toHaveLength(1);
		expect(reminderAnims).toHaveLength(1);
		expect(notesAnims[0]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);

		cardAnims[0]?.resolve();
		await Promise.resolve();
		expect(card.hasClass(CARD_ANIMATING_CLASS)).toBe(false);
	});

	it('starts a new item from its title-row height without animating paddingTop so checkbox and title stay in place', async () => {
		stubReducedMotion(false);
		const card = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		card.setCssProps({ 'padding-top': '4px', 'border-style': 'solid', 'border-top-width': '1px', 'border-bottom-width': '1px' });
		const title = card.createEl('textarea', { cls: 'princelists-card-title' });
		stubHeight(title, 24);
		stubHeight(card, 140);
		const cardAnims = stubAnimate(card);

		animateCardOpen(card, 0);

		expect(cardAnims).toHaveLength(1);
		expect(cardAnims[0]?.keyframes[0]?.height).toBe('34px');
		expect(cardAnims[0]?.keyframes[0]?.paddingTop).toBeUndefined();
		expect(cardAnims[0]?.keyframes[0]?.opacity).toBeUndefined();
		expect(cardAnims[0]?.keyframes[1]?.height).toBe('140px');

		cardAnims[0]?.reject();
		await Promise.resolve();
		expect(card.hasClass(CARD_ANIMATING_CLASS)).toBe(false);
	});

	it('skips animating under prefers-reduced-motion: reduce', () => {
		stubReducedMotion(true);
		const card = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		stubHeight(card, 180);
		const cardAnims = stubAnimate(card);

		animateCardOpen(card, 36);

		expect(cardAnims).toHaveLength(0);
		expect(card.hasClass(CARD_ANIMATING_CLASS)).toBe(false);
	});

	it('holds at start height until unloaded note images finish loading before expanding', async () => {
		stubReducedMotion(false);
		const card = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		const notes = card.createDiv({ cls: 'princelists-card-notes' });
		const img = notes.createEl('img', { attr: { src: 'app://local/photo.jpg' } });
		Object.defineProperty(img, 'complete', { configurable: true, value: false });
		Object.defineProperty(img, 'naturalHeight', { configurable: true, value: 0 });
		let currentHeight = 120;
		card.getBoundingClientRect = () => ({ height: currentHeight, width: 300, top: 0, bottom: currentHeight, left: 0, right: 300, x: 0, y: 0, toJSON: () => ({}) });
		const cardAnims = stubAnimate(card);

		animateCardOpen(card, 36);

		expect(card.hasClass(CARD_ANIMATING_CLASS)).toBe(true);
		expect(card.hasClass(CARD_HOLDING_CLASS)).toBe(true);
		expect(card.style.getPropertyValue('--princelists-card-hold-height')).toBe('36px');
		expect(cardAnims).toHaveLength(0);

		currentHeight = 320;
		img.dispatchEvent(new Event('load'));
		await Promise.resolve();
		await Promise.resolve();

		expect(card.hasClass(CARD_HOLDING_CLASS)).toBe(false);
		expect(card.style.getPropertyValue('--princelists-card-hold-height')).toBe('');
		expect(cardAnims).toHaveLength(1);
		expect(cardAnims[0]?.keyframes[0]?.height).toBe('36px');
		expect(cardAnims[0]?.keyframes[1]?.height).toBe('320px');

		cardAnims[0]?.resolve();
		await Promise.resolve();
		expect(card.hasClass(CARD_ANIMATING_CLASS)).toBe(false);
	});

	it('waits for img.decode() to settle and expands even when decode() rejects', async () => {
		stubReducedMotion(false);
		const resolveCard = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		const resolveImg = resolveCard.createEl('img', { attr: { src: 'app://local/ok.jpg' } });
		Object.defineProperty(resolveImg, 'complete', { configurable: true, value: false });
		let resolveDecode!: () => void;
		resolveImg.decode = () => new Promise<void>((res) => {
			resolveDecode = res;
		});
		stubHeight(resolveCard, 220);
		const resolveAnims = stubAnimate(resolveCard);

		animateCardOpen(resolveCard, 36);
		resolveImg.dispatchEvent(new Event('load'));
		await Promise.resolve();
		expect(resolveAnims).toHaveLength(0);
		resolveDecode();
		await Promise.resolve();
		await Promise.resolve();
		expect(resolveAnims).toHaveLength(1);

		const rejectCard = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		const rejectImg = rejectCard.createEl('img', { attr: { src: 'app://local/corrupt.jpg' } });
		Object.defineProperty(rejectImg, 'complete', { configurable: true, value: false });
		let rejectDecode!: () => void;
		rejectImg.decode = () => new Promise<void>((_, rej) => {
			rejectDecode = rej;
		});
		stubHeight(rejectCard, 220);
		const rejectAnims = stubAnimate(rejectCard);

		animateCardOpen(rejectCard, 36);
		rejectImg.dispatchEvent(new Event('load'));
		await Promise.resolve();
		expect(rejectAnims).toHaveLength(0);
		rejectDecode();
		await Promise.resolve();
		await Promise.resolve();
		expect(rejectAnims).toHaveLength(1);
	});

	it('does not stall on broken already-complete images and times out slow images cleanly', async () => {
		stubReducedMotion(false);
		const brokenCard = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		const brokenImg = brokenCard.createEl('img', { attr: { src: 'app://local/missing.jpg' } });
		Object.defineProperty(brokenImg, 'complete', { configurable: true, value: true });
		Object.defineProperty(brokenImg, 'naturalHeight', { configurable: true, value: 0 });
		stubHeight(brokenCard, 180);
		const brokenAnims = stubAnimate(brokenCard);

		animateCardOpen(brokenCard, 36);
		expect(brokenAnims).toHaveLength(1);

		vi.useFakeTimers();
		try {
			const slowCard = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
			const slowImg = slowCard.createEl('img', { attr: { src: 'https://example.com/slow.jpg' } });
			Object.defineProperty(slowImg, 'complete', { configurable: true, value: false });
			stubHeight(slowCard, 200);
			const slowAnims = stubAnimate(slowCard);

			animateCardOpen(slowCard, 36);
			expect(slowAnims).toHaveLength(0);
			vi.advanceTimersByTime(80);
			await Promise.resolve();
			expect(slowAnims).toHaveLength(1);

			// Disconnecting mid-wait cleans up hold styles and skips animating.
			const detachedCard = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
			const detachedImg = detachedCard.createEl('img', { attr: { src: 'https://example.com/slow2.jpg' } });
			Object.defineProperty(detachedImg, 'complete', { configurable: true, value: false });
			stubHeight(detachedCard, 200);
			const detachedAnims = stubAnimate(detachedCard);

			animateCardOpen(detachedCard, 36);
			detachedCard.remove();
			vi.advanceTimersByTime(80);
			await Promise.resolve();
			expect(detachedAnims).toHaveLength(0);
			expect(detachedCard.hasClass(CARD_ANIMATING_CLASS)).toBe(false);
			expect(detachedCard.style.getPropertyValue('--princelists-card-hold-height')).toBe('');
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('captureCardClose and animateRowClose', () => {
	it('collapses the replacement row from the captured card height and removes the closing class on finish', async () => {
		stubReducedMotion(false);
		const card = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		stubHeight(card, 176);
		stubAnimate(card);

		const snapshot = captureCardClose(card);
		expect(snapshot?.height).toBe(176);

		const row = document.body.createEl('li', { cls: 'princelists-item' });
		row.style.setProperty('background-color', 'rgb(20, 20, 20)');
		stubHeight(row, 34);
		const rowAnims = stubAnimate(row);

		animateRowClose(row, snapshot);

		expect(row.hasClass(ROW_CLOSING_CLASS)).toBe(true);
		expect(rowAnims).toHaveLength(1);
		expect(rowAnims[0]?.options).toEqual({ duration: CARD_CLOSE_DURATION_MS, easing: CARD_EASING });
		expect(rowAnims[0]?.keyframes[0]?.height).toBe('176px');
		expect(rowAnims[0]?.keyframes[1]?.height).toBe('34px');
		expect(rowAnims[0]?.keyframes[1]?.backgroundColor).toBe('rgb(20, 20, 20)');

		rowAnims[0]?.resolve();
		await Promise.resolve();
		expect(row.hasClass(ROW_CLOSING_CLASS)).toBe(false);
	});

	it('removes ROW_CLOSING_CLASS when the close animation is canceled', async () => {
		stubReducedMotion(false);
		const card = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		stubHeight(card, 176);
		stubAnimate(card);
		const snapshot = captureCardClose(card);

		const row = document.body.createEl('li', { cls: 'princelists-item' });
		stubHeight(row, 34);
		const rowAnims = stubAnimate(row);

		animateRowClose(row, snapshot);
		expect(row.hasClass(ROW_CLOSING_CLASS)).toBe(true);

		rowAnims[0]?.reject();
		await Promise.resolve();
		expect(row.hasClass(ROW_CLOSING_CLASS)).toBe(false);
	});

	it('returns null from captureCardClose under prefers-reduced-motion: reduce', () => {
		stubReducedMotion(true);
		const card = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		stubHeight(card, 176);
		stubAnimate(card);

		expect(captureCardClose(card)).toBeNull();
	});
});

describe('gallery modal close helpers', () => {
	it('freezes notes height before CodeMirror teardown', () => {
		const card = document.body.createEl('li', { cls: 'princelists-item princelists-card' });
		const notes = card.createDiv({ cls: 'princelists-card-notes' });
		stubHeight(notes, 92);

		freezeGalleryNotesHeight(card);

		expect(notes.style.getPropertyValue('--princelists-notes-frozen-height')).toBe('92px');
	});

	it('blurs focused descendants, sets inert and aria-hidden, and waits for overlay and dialog transitions before removing', async () => {
		stubReducedMotion(false);
		const container = document.body.createDiv({ cls: 'princelists-gallery-modal-open' });
		const overlay = container.createDiv({ cls: 'princelists-gallery-overlay' });
		const dialog = overlay.createDiv({ cls: 'princelists-gallery-dialog' });
		const title = dialog.createEl('textarea', { cls: 'princelists-card-title' });
		title.focus();
		expect(document.activeElement).toBe(title);

		let resolveOverlay!: () => void;
		let resolveDialog!: () => void;
		const overlayFinished = new Promise<void>((res) => {
			resolveOverlay = res;
		});
		const dialogFinished = new Promise<void>((res) => {
			resolveDialog = res;
		});
		overlay.getAnimations = () => [{ finished: overlayFinished } as unknown as Animation];
		dialog.getAnimations = () => [{ finished: dialogFinished } as unknown as Animation];

		animateGalleryOverlayClose(overlay);

		expect(document.activeElement).not.toBe(title);
		expect(overlay.hasAttribute('inert')).toBe(true);
		expect(overlay.getAttribute('aria-hidden')).toBe('true');
		expect(overlay.hasAttribute('data-closing')).toBe(true);
		expect(overlay.isConnected).toBe(true);
		expect(container.hasClass('princelists-gallery-modal-open')).toBe(true);

		resolveOverlay();
		resolveDialog();
		await Promise.all([overlayFinished, dialogFinished]);
		await Promise.resolve();
		await Promise.resolve();
		expect(overlay.isConnected).toBe(false);
		expect(container.hasClass('princelists-gallery-modal-open')).toBe(false);
	});

	it('removes gallery overlay via failsafe timeout if exit transitions never settle', async () => {
		stubReducedMotion(false);
		vi.useFakeTimers();
		try {
			const container = document.body.createDiv({ cls: 'princelists-gallery-modal-open' });
			const overlay = container.createDiv({ cls: 'princelists-gallery-overlay' });
			overlay.getAnimations = () => [{ finished: new Promise(() => undefined) } as unknown as Animation];

			animateGalleryOverlayClose(overlay);
			expect(overlay.isConnected).toBe(true);

			vi.advanceTimersByTime(300);
			await Promise.resolve();
			await Promise.resolve();
			expect(overlay.isConnected).toBe(false);
			expect(container.hasClass('princelists-gallery-modal-open')).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});

	it('removes overlay synchronously when reduced motion is enabled or no transitions are running', () => {
		stubReducedMotion(true);
		const overlay = document.body.createDiv({ cls: 'princelists-gallery-overlay' });
		animateGalleryOverlayClose(overlay);
		expect(overlay.isConnected).toBe(false);

		stubReducedMotion(false);
		const overlay2 = document.body.createDiv({ cls: 'princelists-gallery-overlay' });
		overlay2.getAnimations = () => [];
		animateGalleryOverlayClose(overlay2);
		expect(overlay2.isConnected).toBe(false);
	});

	it('clearClosingGalleryOverlays removes in-flight closing overlays immediately', () => {
		const container = document.body.createDiv();
		const closing = container.createDiv({ cls: 'princelists-gallery-overlay', attr: { 'data-closing': '' } });
		const active = container.createDiv({ cls: 'princelists-gallery-overlay' });

		clearClosingGalleryOverlays(container);

		expect(closing.isConnected).toBe(false);
		expect(active.isConnected).toBe(true);
	});
});
