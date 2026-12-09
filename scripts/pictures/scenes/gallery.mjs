// Weeknight dinners in gallery view beside the file explorer, showing recipe photo tiles under
// headings with tags, dates, stars and a placeholder card.
import { DESKTOP, RESTING_POINT } from '../listing.mjs';
import { hover, setFolders, showAlone, sleep, still } from '../page.mjs';

async function waitForGalleryImages(session) {
	await session.evaluate(`(async () => {
		const imgs = [...document.querySelectorAll('.princelists-gallery-img')];
		await Promise.all(imgs.map((img) => {
			if (img.complete && img.naturalWidth > 0) return img.decode?.().catch(() => {});
			return new Promise((resolve) => {
				const done = () => resolve();
				img.addEventListener('load', done, { once: true });
				img.addEventListener('error', done, { once: true });
				setTimeout(done, 4000);
			});
		}));
	})()`);
}

/** Takes the gallery picture as `target`, which the listing's fifth desktop shot shares with this one. */
export async function shootGallery(session, target, out) {
	await waitForGalleryImages(session);
	await hover(session, RESTING_POINT.x, RESTING_POINT.y);
	await sleep(300);
	await still(session, target, out);
}

const scene = {
	name: 'gallery',
	...DESKTOP,
	async setup(session) {
		await setFolders(session, ['Home', 'Media', 'Projects', 'Recipes', 'Travel']);
		await showAlone(session, 'Recipes/Weeknight dinners.md', 'list');
	},
	shoot: (session, out) => shootGallery(session, scene, out),
};
export default scene;
