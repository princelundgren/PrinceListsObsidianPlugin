// The README's Gallery view picture, under a caption, as the listing's fifth desktop shot.
import gallery, { shootGallery } from './gallery.mjs';

const scene = {
	...gallery,
	name: 'desktop-5-gallery',
	caption: 'Switch any list to a picture gallery',
	shoot: (session, out) => shootGallery(session, scene, out),
};
export default scene;
