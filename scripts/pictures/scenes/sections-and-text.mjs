// In To do, holding + opens the add menu to add a Weekend heading, which is dragged up below Work,
// then New text is dragged under Weekend for a short note, and + is dragged twice to add two items
// under it.
import { rowOf } from '../listing.mjs';
import { boundsOf, drawnMouse, headingBounds, hover, middleOf, paneClip, setFolders, showAlone, sleep, type, undoingChanges } from '../page.mjs';
import { pointer } from '../pointer.mjs';
import { recordGif } from '../record.mjs';

const HEADING = 'Weekend';
const NOTE = 'Pick two for Saturday morning.';
const FIRST_ITEM = 'wash the car';
const SECOND_ITEM = 'mow the lawn';
// Right of the list's description, clear of every row; EMPTY is in the scroll container's margin.
const REST = { x: 760, y: 118 };
const EMPTY = { x: 812, y: 180 };

const scene = {
	name: 'sections-and-text',
	phone: false,
	// The list's pane alone, about 600 wide beside the file explorer.
	page: { width: 840, height: 603 },
	clip: paneClip,
	scale: 1,
	theme: 'dark',
	async setup(session) {
		await setFolders(session, ['Home', 'Media', 'Projects', 'Travel']);
		await showAlone(session, 'To do.md', 'list');
		await hover(session, REST.x, REST.y);
	},
	async shoot(session, out) {
		await undoingChanges(session, 'To do.md', 'Attachments', () => recordGif(session, scene, out, () => createAndOrganize(session)));
	},
};

async function createAndOrganize(session) {
	const mouse = drawnMouse(session, REST.x, REST.y);
	const openAddMenu = async () => {
		const plus = middleOf(await boundsOf(session, '.princelists-new-item'));
		await mouse.glide(plus.x, plus.y);
		await sleep(150);
		await mouse.press();
		await sleep(650);
		await mouse.release();
		await sleep(400);
	};
	const dragPlusBelow = async (targetBounds) => {
		const plus = middleOf(await boundsOf(session, '.princelists-new-item'));
		await mouse.glide(plus.x, plus.y);
		await sleep(150);
		await mouse.press();
		await sleep(120);
		await mouse.glide(targetBounds.x + targetBounds.width / 2, targetBounds.y + targetBounds.height * 0.8, 900);
		await sleep(250);
		await mouse.release();
		await sleep(500);
	};

	const closeByClickingOutside = async (pauseMs) => {
		await mouse.glide(EMPTY.x, EMPTY.y, 450);
		await sleep(120);
		await mouse.click();
		await sleep(pauseMs);
	};

	await pointer(session, REST.x, REST.y, 'move');
	await sleep(600);

	// 1. Hold + and add a new heading.
	await openAddMenu();
	const headingPill = middleOf(await boundsOf(session, '[data-add-kind="heading"]'));
	await mouse.glide(headingPill.x, headingPill.y, 350);
	await sleep(150);
	await mouse.click();
	await sleep(450);
	await type(session, HEADING);
	await sleep(250);
	await closeByClickingOutside(600);

	// 2. Drag the new heading up below Work.
	const weekend = await headingBounds(session, HEADING);
	await mouse.glide(weekend.x + 50, weekend.y + weekend.height / 2);
	await sleep(200);
	const work = await headingBounds(session, 'Work');
	await mouse.press();
	await sleep(120);
	await mouse.glide(weekend.x + 50, work.y + work.height * 0.2, 1000);
	await sleep(300);
	await mouse.release();
	await sleep(800);

	// 3. Hold + and drag New text under Weekend.
	await openAddMenu();
	const textPill = middleOf(await boundsOf(session, '[data-add-kind="text"]'));
	await mouse.glide(textPill.x, textPill.y, 350);
	await sleep(150);
	const weekendNow = await headingBounds(session, HEADING);
	await mouse.press();
	await sleep(120);
	await mouse.glide(weekendNow.x + weekendNow.width / 2, weekendNow.y + weekendNow.height * 0.85, 950);
	await sleep(250);
	await mouse.release();
	await sleep(500);
	await type(session, NOTE);
	await sleep(400);
	await closeByClickingOutside(600);

	// 4. Drag + under the text to add two items.
	const noteBounds = await boundsOf(session, '.princelists-text', NOTE);
	await dragPlusBelow(noteBounds);
	await type(session, FIRST_ITEM);
	await sleep(250);
	await closeByClickingOutside(550);

	const firstRow = await rowOf(session, FIRST_ITEM);
	await dragPlusBelow(firstRow);
	await type(session, SECOND_ITEM);
	await sleep(250);
	await closeByClickingOutside(300);
	await mouse.glide(REST.x, REST.y, 400);
	await sleep(1800);
}

export default scene;
