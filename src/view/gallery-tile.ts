import { setIcon, type App, type Component } from 'obsidian';
import type { ItemRow } from '../core/display';
import { notesStartLine } from '../core/edit-items';
import { itemMediaLinks } from '../core/gallery-picture';
import type { Line } from '../core/lines';
import { itemAt, type ListModel } from '../core/parse';
import { dayOf } from '../core/when';
import { addHiddenLabel } from './dom';
import type { PrinceListView } from './list-view';
import { renderInline } from './notes';
import { addTickZone, CHECKBOX_CLASS, ITEM_CLASS, ITEM_TITLE_CLASS, LINE_ATTR, ROWS_DRAG, showDone, type RowHost } from './render-list';
import { addReminder, addRepeat, addStar, addTags, addWhen } from './row-marks';

export const GALLERY_CLASS = 'princelists-gallery';
export const GALLERY_TILE_CLASS = 'princelists-gallery-tile';
export const GALLERY_MEDIA_CLASS = 'princelists-gallery-media';
export const GALLERY_IMG_CLASS = 'princelists-gallery-img';
export const GALLERY_VIDEO_CLASS = 'princelists-gallery-video';
export const GALLERY_VIDEO_BADGE_CLASS = 'princelists-gallery-video-badge';
export const GALLERY_PLACEHOLDER_CLASS = 'princelists-gallery-placeholder';
const GALLERY_BODY_CLASS = 'princelists-gallery-body';
const GALLERY_TAGS_CLASS = 'princelists-gallery-tags';
const GALLERY_BADGE_CLASS = 'princelists-gallery-badge';
const GALLERY_BADGE_CHECK_CLASS = 'princelists-gallery-badge-check';
const GALLERY_BADGE_DATE_CLASS = 'princelists-gallery-badge-date';
const GALLERY_BADGE_STAR_CLASS = 'princelists-gallery-badge-star';

export interface GalleryThumbnail {
	url: string;
	kind: 'image' | 'video';
}

/** Resolves the first vault picture or video in the item's notes to a resource URL, or null when none resolves. */
export function resolveItemThumbnail(
	app: App,
	sourcePath: string,
	lines: readonly Line[],
	model: Readonly<ListModel>,
	titleLine: number,
): GalleryThumbnail | null {
	const item = itemAt(model, titleLine);
	if (!item) return null;
	const start = notesStartLine(lines, item);
	if (start >= item.endLine) return null;
	const noteLines = lines.slice(start, item.endLine).map((line) => line.text);
	for (const { linkpath, kind } of itemMediaLinks(noteLines)) {
		const file = app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath);
		if (file) return { url: app.vault.getResourcePath(file), kind };
	}
	return null;
}

/** Builds a gallery tile `<li class="princelists-item princelists-gallery-tile">` for `row`. */
export function buildGalleryTile(
	host: RowHost,
	sourcePath: string,
	row: ItemRow,
	thumbnail: GalleryThumbnail | null,
	blocks: Map<HTMLElement, Component>,
): HTMLLIElement {
	const tileEl = createEl('li', { cls: `${ITEM_CLASS} ${GALLERY_TILE_CLASS}`, attr: { [LINE_ATTR]: row.titleLine } });
	if (ROWS_DRAG && host.dragsRows) tileEl.draggable = true;
	const media = tileEl.createDiv({ cls: GALLERY_MEDIA_CLASS });
	if (thumbnail?.kind === 'image') {
		media.createEl('img', {
			cls: GALLERY_IMG_CLASS,
			attr: { src: thumbnail.url, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' },
		});
	} else if (thumbnail?.kind === 'video') {
		const video = media.createEl('video', {
			cls: GALLERY_VIDEO_CLASS,
			attr: {
				src: `${thumbnail.url}#t=0.001`,
				preload: 'metadata',
				playsinline: '',
				disablepictureinpicture: '',
				draggable: 'false',
				tabindex: '-1',
				'aria-hidden': 'true',
			},
		});
		video.muted = true;
		const playBadge = media.createDiv({ cls: GALLERY_VIDEO_BADGE_CLASS, attr: { 'aria-hidden': 'true' } });
		setIcon(playBadge, 'play');
	} else {
		appendPlaceholder(media);
	}
	const checkBadge = media.createDiv({ cls: `${GALLERY_BADGE_CLASS} ${GALLERY_BADGE_CHECK_CLASS}` });
	addTickZone(checkBadge);
	addHiddenLabel(checkBadge.createEl('input', { cls: CHECKBOX_CLASS, type: 'checkbox' }), row.label);
	if (row.starred) {
		const starBadge = media.createDiv({ cls: `${GALLERY_BADGE_CLASS} ${GALLERY_BADGE_STAR_CLASS}` });
		addStar(starBadge);
	}
	const hasDateBadge = row.when !== null || row.repeats || row.reminder !== null;
	if (hasDateBadge) {
		const dateBadge = media.createDiv({ cls: `${GALLERY_BADGE_CLASS} ${GALLERY_BADGE_DATE_CLASS}` });
		const today = dayOf(new Date());
		if (row.when !== null) addWhen(dateBadge, row.when, today, row.done, host.overdueStyle());
		if (row.repeats) addRepeat(dateBadge);
		if (row.reminder !== null) addReminder(dateBadge, row.reminder, row.when, today, host.overdueStyle().defaultReminderTime);
	}
	const body = tileEl.createDiv({ cls: GALLERY_BODY_CLASS });
	const titleBlock = renderInline(host, sourcePath, body.createDiv({ cls: ITEM_TITLE_CLASS }), row.title);
	if (titleBlock) blocks.set(tileEl, titleBlock);
	if (row.tailTags.length > 0) {
		const tags = body.createDiv({ cls: GALLERY_TAGS_CLASS });
		addTags(tags, row.tailTags);
	}
	showDone(tileEl, row);
	return tileEl;
}

/** Registers capture-phase listeners on the view to swap broken or undecodable gallery thumbnails to placeholders. */
export function registerGalleryErrorHandler(view: PrinceListView): void {
	view.registerDomEvent(
		view.contentEl,
		'error',
		(evt) => {
			const target = evt.target;
			if (!target || !('instanceOf' in target)) return;
			const node = target as Node;
			const isImg = node.instanceOf(HTMLImageElement) && node.hasClass(GALLERY_IMG_CLASS);
			const isVideo = node.instanceOf(HTMLVideoElement) && node.hasClass(GALLERY_VIDEO_CLASS);
			if (!isImg && !isVideo) return;
			replaceWithPlaceholder(node as HTMLElement, isVideo);
		},
		{ capture: true },
	);
	view.registerDomEvent(
		view.contentEl,
		'loadedmetadata',
		(evt) => {
			const target = evt.target;
			if (!target || !('instanceOf' in target)) return;
			const node = target as Node;
			if (!node.instanceOf(HTMLVideoElement) || !node.hasClass(GALLERY_VIDEO_CLASS)) return;
			if (node.videoWidth === 0 || node.videoHeight === 0) replaceWithPlaceholder(node, true);
		},
		{ capture: true },
	);
}

function replaceWithPlaceholder(el: HTMLElement, isVideo: boolean): void {
	const media = el.parentElement;
	if (!media || !media.hasClass(GALLERY_MEDIA_CLASS)) return;
	el.remove();
	if (isVideo) media.querySelector(`.${GALLERY_VIDEO_BADGE_CLASS}`)?.remove();
	appendPlaceholder(media);
}

function appendPlaceholder(media: HTMLElement): void {
	const placeholder = media.createDiv({ cls: GALLERY_PLACEHOLDER_CLASS, attr: { 'aria-hidden': 'true' } });
	setIcon(placeholder, 'image');
}
