// Weeknight dinners in gallery view beside the file explorer, showing recipe photo tiles under
// headings with tags, dates, stars and a placeholder card.
import { DESKTOP, RESTING_POINT } from '../listing.mjs';
import { hover, setFolders, showAlone, sleep, still } from '../page.mjs';

async function waitForGalleryImages(session) {
	await session.evaluate(`(async () => {
		const imgs = [...document.querySelectorAll('.princelists-gallery-img')];
		await Promise.all(imgs.map(async (img) => {
			if (!img.complete) {
				await new Promise((resolve) => {
					const timer = setTimeout(resolve, 4000);
					const done = () => {
						clearTimeout(timer);
						resolve();
					};
					img.addEventListener('load', done, { once: true });
					img.addEventListener('error', done, { once: true });
				});
			}
			if (img.complete && img.naturalWidth > 0) await img.decode?.().catch(() => {});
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
