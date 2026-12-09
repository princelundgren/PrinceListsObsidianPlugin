// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';

const animateMocks = vi.hoisted(() => ({
	animateCardOpen: vi.fn(),
	animateGalleryOverlayClose: vi.fn((overlay: HTMLElement) => {
		overlay.remove();
	}),
	animateRowClose: vi.fn(),
	captureCardClose: vi.fn(() => ({ height: 160, marginBottom: '8px', backgroundColor: 'rgb(0, 0, 0)', boxShadow: 'none' })),
	clearClosingGalleryOverlays: vi.fn(),
	freezeGalleryNotesHeight: vi.fn(),
	removeGalleryOverlay: vi.fn((overlay: HTMLElement | null | undefined) => {
		const parent = overlay?.parentElement ?? null;
		overlay?.remove();
		if (parent && !parent.querySelector('.princelists-gallery-overlay')) {
			parent.removeClass('princelists-gallery-modal-open');
		}
	}),
}));

vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Component: class {},
	FuzzySuggestModal: class {},
	ItemView: class {},
	MarkdownRenderChild: class {},
	MarkdownRenderer: { render: () => Promise.resolve() },
	Modal: class {},
	Notice: class {},
	Platform: { isDesktop: true, isMobile: false },
	PluginSettingTab: class {},
	getLanguage: () => 'en',
	setIcon: () => {},
}));

vi.mock('../../src/view/notes-editor', () => ({
	lockNotesEditor: () => {},
	showNotesEditor: () => null,
}));

vi.mock('../../src/view/card-animate', () => ({
	GALLERY_MODAL_OPEN_CLASS: 'princelists-gallery-modal-open',
	...animateMocks,
}));

import { CollapsedHeadings } from '../../src/core/collapsed';
import { ListEditing } from '../../src/core/editing';
import { NO_INHERITED_TAGS } from '../../src/core/inherited-tags';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import { DEFAULT_SETTINGS } from '../../src/obsidian/settings';
import {
	closeCard,
	dismissCard,
	GALLERY_MODAL_OPEN_CLASS,
	GALLERY_OVERLAY_CLASS,
	NO_CARD_ANIMATIONS_CLASS,
	openCard,
} from '../../src/view/card';
import type { CardHost } from '../../src/view/card-host';
import { ITEM_CLASS, LINE_ATTR } from '../../src/view/render-list';

function makeHost(options: { animateCards?: boolean; gallery?: boolean; text?: string; file?: CardHost['file'] } = {}) {
	const text = options.text ?? '- [ ] First item\n';
	const editing = new ListEditing(() => 0);
	editing.text = text;
	const contentEl = document.body.createDiv();
	const listEl = contentEl.createEl('ul', { cls: 'princelists-items' });
	const rowEl = listEl.createEl('li', { cls: ITEM_CLASS, attr: { [LINE_ATTR]: '0' } });
	rowEl.getBoundingClientRect = () => ({ height: 36, width: 300, top: 0, bottom: 36, left: 0, right: 300, x: 0, y: 0, toJSON: () => ({}) });

	const render = vi.fn();
	const host = {
		app: { secretStorage: { getSecret: () => null }, loadLocalStorage: () => false } as unknown as App,
		containerEl: contentEl,
		contentEl,
		editing,
		collapsed: new CollapsedHeadings(editing),
		archiveDelay: { ms: 0 },
		overdueLook: {
			style: {
				label: 'yesterday-or-date',
				overdueColor: 'none',
				todayColor: 'none',
				upcomingColor: 'none',
				starColor: 'none',
				tagColor: 'none',
				defaultReminderTime: '09:00',
				animateCards: options.animateCards ?? true,
			},
		},
		blocks: new Map(),
		enqueue: () => Promise.resolve(),
		text,
		get selected() {
			return editing.selected;
		},
		sourcePath: 'List.md',
		filter: null,
		textEditor: null,
		file: options.file ?? null,
		card: null,
		tagField: null,
		tagSheet: null,
		repeatPopover: null,
		datePopover: null,
		shownMenu: null,
		swallowNextClick: false,
		outsideChanges: 0,
		viewClosed: false,
		showArchived: false,
		lines: () => splitLines(text),
		parse: () => {
			const lines = splitLines(text);
			const model = parseList(lines, 0);
			return { lines, model, inherited: NO_INHERITED_TAGS };
		},
		render,
		requestSave: () => {},
		save: () => Promise.resolve(),
		dropBlock: () => {},
		rereadText: () => {},
		isRowVisible: () => true,
		isGallery: () => options.gallery ?? false,
	} as unknown as CardHost;

	return { host, contentEl, render };
}

afterEach(() => {
	document.body.replaceChildren();
	vi.clearAllMocks();
});

Object.defineProperty(window, 'ResizeObserver', {
	configurable: true,
	writable: true,
	value: class {
		observe(): void {}
		unobserve(): void {}
		disconnect(): void {}
	},
});

describe('card animation wiring and animateCards setting', () => {
	it('defaults animateCards to true in DEFAULT_SETTINGS', () => {
		expect(DEFAULT_SETTINGS.animateCards).toBe(true);
	});

	it('animates inline open and close when animateCards is true, and skips when false or animate: false', () => {
		const enabled = makeHost({ animateCards: true });
		openCard(enabled.host, 0);
		expect(animateMocks.animateCardOpen).toHaveBeenCalledTimes(1);
		expect(animateMocks.animateCardOpen).toHaveBeenCalledWith(enabled.host.card?.el, 36);

		closeCard(enabled.host);
		expect(animateMocks.captureCardClose).toHaveBeenCalledTimes(1);
		expect(animateMocks.animateRowClose).toHaveBeenCalledTimes(1);

		vi.clearAllMocks();
		openCard(enabled.host, 0);
		closeCard(enabled.host, { animate: false });
		expect(animateMocks.captureCardClose).not.toHaveBeenCalled();
		expect(animateMocks.animateRowClose).toHaveBeenCalledWith(expect.any(HTMLElement), null);

		vi.clearAllMocks();
		const disabled = makeHost({ animateCards: false });
		openCard(disabled.host, 0);
		expect(animateMocks.animateCardOpen).not.toHaveBeenCalled();
		closeCard(disabled.host);
		expect(animateMocks.captureCardClose).not.toHaveBeenCalled();
	});

	it('applies NO_CARD_ANIMATIONS_CLASS on gallery overlay when animateCards is false, renders immediately for inserted items, and clears overlays on dismiss', () => {
		const galleryOn = makeHost({ animateCards: true, gallery: true });
		const inserted = { textBefore: '', textAfter: '- [ ] \n', edit: { kind: 'insert' as const, at: 0, count: 1 } };
		openCard(galleryOn.host, 0, true, inserted);
		expect(animateMocks.clearClosingGalleryOverlays).toHaveBeenCalledWith(galleryOn.contentEl);
		expect(galleryOn.render).toHaveBeenCalledTimes(1);
		const overlayOn = galleryOn.contentEl.querySelector(`.${GALLERY_OVERLAY_CLASS}`);
		expect(overlayOn?.hasClass(NO_CARD_ANIMATIONS_CLASS)).toBe(false);
		expect(galleryOn.contentEl.hasClass(GALLERY_MODAL_OPEN_CLASS)).toBe(true);

		closeCard(galleryOn.host);
		expect(animateMocks.freezeGalleryNotesHeight).toHaveBeenCalledTimes(1);
		expect(animateMocks.animateGalleryOverlayClose).toHaveBeenCalledWith(overlayOn);

		vi.clearAllMocks();
		const galleryOff = makeHost({ animateCards: false, gallery: true });
		openCard(galleryOff.host, 0);
		const overlayOff = galleryOff.contentEl.querySelector(`.${GALLERY_OVERLAY_CLASS}`);
		expect(overlayOff?.hasClass(NO_CARD_ANIMATIONS_CLASS)).toBe(true);
		closeCard(galleryOff.host);
		expect(animateMocks.animateGalleryOverlayClose).not.toHaveBeenCalled();
		expect(animateMocks.removeGalleryOverlay).toHaveBeenCalledWith(overlayOff);
		expect(galleryOff.contentEl.hasClass(GALLERY_MODAL_OPEN_CLASS)).toBe(false);

		vi.clearAllMocks();
		openCard(galleryOn.host, 0);
		dismissCard(galleryOn.host);
		expect(animateMocks.clearClosingGalleryOverlays).toHaveBeenCalledWith(galleryOn.contentEl);
		expect(animateMocks.removeGalleryOverlay).toHaveBeenCalledTimes(1);
		expect(galleryOn.contentEl.hasClass(GALLERY_MODAL_OPEN_CLASS)).toBe(false);
	});

	it('handles animation paths when closing a newly inserted empty item', () => {
		const inserted = { textBefore: '', textAfter: '- [ ] \n', edit: { kind: 'insert' as const, at: 0, count: 1 } };
		const file = {} as CardHost['file'];

		const inline = makeHost({ animateCards: true, text: '- [ ] \n', file });
		openCard(inline.host, 0, true, inserted);
		closeCard(inline.host);
		expect(animateMocks.captureCardClose).not.toHaveBeenCalled();

		vi.clearAllMocks();
		const galleryOn = makeHost({ animateCards: true, gallery: true, text: '- [ ] \n', file });
		openCard(galleryOn.host, 0, true, inserted);
		closeCard(galleryOn.host);
		expect(animateMocks.animateGalleryOverlayClose).toHaveBeenCalledTimes(1);
		expect(animateMocks.removeGalleryOverlay).not.toHaveBeenCalled();

		vi.clearAllMocks();
		const galleryOff = makeHost({ animateCards: false, gallery: true, text: '- [ ] \n', file });
		openCard(galleryOff.host, 0, true, inserted);
		closeCard(galleryOff.host);
		expect(animateMocks.animateGalleryOverlayClose).not.toHaveBeenCalled();
		expect(animateMocks.removeGalleryOverlay).toHaveBeenCalledTimes(1);
	});
});
