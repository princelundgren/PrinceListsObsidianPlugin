import { Notice } from 'obsidian';
import { ownEdit } from '../core/follow';
import { galleryEditKind, planGalleryView } from '../core/gallery-edit';
import { applyMarkerEdit } from '../core/marker-edit';
import { isGalleryList, isListText, readFrontmatter, sameButView } from '../obsidian/marker';
import type { PrinceListView } from './list-view';
import { enqueueAt, writePlanned } from './write';

export const GALLERY_VIEW_REFUSED_NOTICE = "The list's view can't be changed here. Use Show file properties.";

/** Toggles `princelists-view: gallery` in the list's frontmatter via a surgical line edit. */
export function toggleGalleryView(view: PrinceListView): void {
	enqueueAt(view, null, async () => {
		let refused = false;
		const written = await writePlanned(view, (text) => {
			if (!isListText(text)) return null;
			const nextGallery = !isGalleryList(text);
			const plan = planGalleryView(text, readFrontmatter(text), nextGallery);
			if (plan === null) return null;
			if ('refused' in plan) {
				refused = true;
				return null;
			}
			const next = applyMarkerEdit(text, plan);
			if (!sameButView(text, next) || isGalleryList(next) !== nextGallery) {
				refused = true;
				return null;
			}
			return { next, edit: ownEdit(plan.start, text, next, galleryEditKind(plan)) };
		});
		if (written) view.render();
		if (refused) new Notice(GALLERY_VIEW_REFUSED_NOTICE);
	});
}
