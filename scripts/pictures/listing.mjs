// What the scenes share beyond page.mjs: the listing's page sizes and the ticks its Groceries shots
// show, and where an item's title, row and checkbox are.
import { boundsOf, middleOf, setFolders, showAlone, sleep, undoingChanges } from './page.mjs';

export const DESKTOP = { phone: false, page: { width: 1200, height: 800 }, scale: 2, theme: 'dark' };
export const PHONE = { phone: true, page: { width: 450, height: 800 }, scale: 2, theme: 'dark' };

// Above the list's title, where nothing shows a hover state or a tooltip.
export const RESTING_POINT = { x: 1000, y: 90 };

const TICKED = ['bananas', 'tomatoes on the vine'];

/** Returns where the item titled `title` has its title, throwing when no item has it. */
export const titleOf = (session, title) => boundsOf(session, '.princelists-item-title', title);

// Where the element `part` picks from the row of the item titled `title` is, throwing when no item has it.
const boundsInRow = (session, title, part) =>
	session.evaluate(`(() => {
		const row = [...document.querySelectorAll('.princelists-item')]
			.find((item) => item.querySelector('.princelists-item-title')?.textContent.trim() === ${JSON.stringify(title)});
		if (!row) throw new Error(${JSON.stringify(`No item in the list is titled "${title}".`)});
		const { x, y, width, height } = (${part})(row).getBoundingClientRect();
		return { x, y, width, height };
	})()`);

/** Returns where the row of the item titled `title` is, throwing when no item has it. */
export const rowOf = (session, title) => boundsInRow(session, title, '(row) => row');

/** Returns the middle of the checkbox of the item titled `title`, throwing when no item has it. */
export const checkboxOf = async (session, title) => middleOf(await boundsInRow(session, title, "(row) => row.querySelector('.princelists-checkbox')"));

/** Shows Groceries alone in the main area. */
export const showGroceries = (session) => showAlone(session, 'Groceries.md', 'list');

/** Shows `file` alone as `view` (see showAlone) beside the file explorer, its folders set as the desktop shots show them. */
export async function showWithFolders(session, file, view) {
	await setFolders(session, ['Home', 'Media', 'Projects', 'Travel']);
	await showAlone(session, file, view);
}

/**
 * Ticks two items in the open Groceries with `press` (`click` or `tap`), runs `act`, then puts the
 * note back as it was.
 */
export async function withTickedGroceries(session, press, act) {
	await undoingChanges(session, 'Groceries.md', 'Attachments', async () => {
		for (const title of TICKED) {
			const { x, y } = await checkboxOf(session, title);
			await press(session, x, y);
			await sleep(400);
		}
		await act();
	});
}

/** Throws unless Settings opens inside the main window, where a screenshot or recording can see it. */
export async function checkSettingsInWindow(session) {
	const config = await session.evaluate(`(async () => {
		const path = app.vault.configDir + '/app.json';
		if (!(await app.vault.adapter.exists(path))) return {};
		const text = await app.vault.adapter.read(path);
		try {
			return JSON.parse(text);
		} catch (error) {
			throw new Error(path + " isn't valid JSON: " + error.message);
		}
	})()`);
	if (config.settingsPopoutWindow !== false) {
		throw new Error('Settings opens in its own window in this vault. Copy the demo vault again, which turns "Open settings in window" off.');
	}
}
