// @vitest-environment jsdom
import './obsidian-dom';
import { describe, expect, it, vi } from 'vitest';
import type { App, TFile } from 'obsidian';

vi.mock('obsidian', () => ({
	AbstractInputSuggest: class {},
	Component: class {},
	FuzzySuggestModal: class {},
	ItemView: class {},
	MarkdownRenderChild: class {},
	Modal: class {},
	Notice: class {},
	Platform: { isDesktop: true, isMobile: false },
	getFrontMatterInfo: () => ({ exists: false }),
	getLanguage: () => 'en',
	setIcon: () => {},
}));

import { itemRow } from '../../src/core/display';
import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';
import type { Card } from '../../src/view/card';
import { isInCardOverlay } from '../../src/view/card-host';
import {
	buildGalleryTile,
	GALLERY_IMG_CLASS,
	GALLERY_MEDIA_CLASS,
	GALLERY_PLACEHOLDER_CLASS,
	GALLERY_TILE_CLASS,
	registerGalleryErrorHandler,
	resolveItemThumbnail,
} from '../../src/view/gallery-tile';
import type { PrinceListView } from '../../src/view/list-view';
import { markDropLine } from '../../src/view/move';
import { HEADING_CLASS, ITEM_CLASS, LINE_ATTR, type RowHost } from '../../src/view/render-list';

describe('resolveItemThumbnail', () => {
	it('skips unresolved links and resolves the first existing vault picture', () => {
		const text = '- [ ] Dinner\n\n\t![[missing.jpg]]\n\t![[found.jpg]]\n';
		const lines = splitLines(text);
		const model = parseList(lines, 0);
		const foundFile = { path: 'Attachments/found.jpg' } as TFile;
		const app = {
			metadataCache: {
				getFirstLinkpathDest: (linkpath: string) => (linkpath === 'found.jpg' ? foundFile : null),
			},
			vault: {
				getResourcePath: (file: TFile) => `app://local/${file.path}`,
			},
		} as unknown as App;
		expect(resolveItemThumbnail(app, 'Recipes.md', lines, model, 0)).toBe('app://local/Attachments/found.jpg');
	});

	it('returns null when an item has no notes or no resolvable vault pictures', () => {
		const text = '- [ ] Plain item\n- [ ] Missing photo\n\n\t![[nope.png]]\n';
		const lines = splitLines(text);
		const model = parseList(lines, 0);
		const app = {
			metadataCache: { getFirstLinkpathDest: () => null },
			vault: { getResourcePath: () => 'unused' },
		} as unknown as App;
		expect(resolveItemThumbnail(app, 'Recipes.md', lines, model, 0)).toBeNull();
		expect(resolveItemThumbnail(app, 'Recipes.md', lines, model, 1)).toBeNull();
	});
});

describe('registerGalleryErrorHandler', () => {
	it('replaces a broken gallery image with a placeholder while preserving corner badges', () => {
		const contentEl = document.createElement('div');
		const media = contentEl.createDiv({ cls: GALLERY_MEDIA_CLASS });
		const img = media.createEl('img', { cls: GALLERY_IMG_CLASS });
		const badge = media.createDiv({ cls: 'princelists-gallery-badge' });
		const view = {
			contentEl,
			registerDomEvent: (el: HTMLElement, type: string, cb: EventListener, opts?: AddEventListenerOptions) => {
				el.addEventListener(type, cb, opts);
			},
		} as unknown as PrinceListView;
		registerGalleryErrorHandler(view);

		img.dispatchEvent(new Event('error'));
		expect(media.querySelector(`.${GALLERY_IMG_CLASS}`)).toBeNull();
		expect(media.querySelector(`.${GALLERY_PLACEHOLDER_CLASS}`)).not.toBeNull();
		expect(media.contains(badge)).toBe(true);
	});
});

describe('isInCardOverlay', () => {
	it('matches elements inside card.el or card.overlay and rejects outside nodes', () => {
		const overlay = document.createElement('div');
		const closeBtn = overlay.createEl('button');
		const cardEl = overlay.createEl('li');
		const title = cardEl.createEl('textarea');
		const outside = document.createElement('div');
		const card = { el: cardEl, overlay } as unknown as Card;

		expect(isInCardOverlay(card, title)).toBe(true);
		expect(isInCardOverlay(card, closeBtn)).toBe(true);
		expect(isInCardOverlay(card, outside)).toBe(false);
		expect(isInCardOverlay(null, closeBtn)).toBe(false);
	});
});

describe('markDropLine in gallery mode', () => {
	it('redirects a below-heading drop onto the left edge of the following gallery tile', () => {
		const rowsEl = document.createElement('div');
		const heading = rowsEl.createDiv({ cls: HEADING_CLASS, attr: { [LINE_ATTR]: '1' } });
		const list = rowsEl.createEl('ul');
		const tile = list.createEl('li', { cls: `${ITEM_CLASS} ${GALLERY_TILE_CLASS}`, attr: { [LINE_ATTR]: '2' } });

		const marked = markDropLine(rowsEl, null, { line: 1, above: false });
		expect(marked).toBe(tile);
		expect(heading.classList.contains('princelists-drop-below')).toBe(false);
		expect(tile.classList.contains('princelists-drop-above')).toBe(true);
	});
});

describe('buildGalleryTile', () => {
	const host = {
		app: {} as App,
		dragsRows: true,
		overdueStyle: () => ({ mode: 'accent', defaultReminderTime: '09:00' }),
	} as unknown as RowHost;

	it('renders thumbnail with draggable="false", corner badges, title, and tail tags', () => {
		const row = itemRow('- [ ] Salmon ⭐ ⏳ 2026-12-10 🔁 every week #fish #quick', 0, new Date(2026, 11, 7), 0);
		const tile = buildGalleryTile(host, 'Recipes.md', row, 'app://local/salmon.jpg', new Map());
		const img = tile.querySelector<HTMLImageElement>(`.${GALLERY_IMG_CLASS}`);
		expect(img?.getAttr('src')).toBe('app://local/salmon.jpg');
		expect(img?.getAttr('draggable')).toBe('false');
		expect(tile.querySelector('.princelists-gallery-badge-check')).not.toBeNull();
		expect(tile.querySelector('.princelists-gallery-badge-star')).not.toBeNull();
		expect(tile.querySelector('.princelists-gallery-badge-date')).not.toBeNull();
		expect(tile.querySelector('.princelists-gallery-tags')).not.toBeNull();
	});

	it('renders placeholder when thumbnailUrl is null and omits empty star/date badges', () => {
		const row = itemRow('- [ ] Plain task', 0, new Date(2026, 11, 7), 0);
		const tile = buildGalleryTile(host, 'Recipes.md', row, null, new Map());
		expect(tile.querySelector(`.${GALLERY_IMG_CLASS}`)).toBeNull();
		expect(tile.querySelector(`.${GALLERY_PLACEHOLDER_CLASS}`)).not.toBeNull();
		expect(tile.querySelector('.princelists-gallery-badge-star')).toBeNull();
		expect(tile.querySelector('.princelists-gallery-badge-date')).toBeNull();
	});
});
