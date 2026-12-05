// Over To do, Obsidian's settings open on PrinceLists' Calendar sync section with Connect calendar
// clicked so the provider picker, guided setup and default reminder time all show.
import { DESKTOP, RESTING_POINT, showWithFolders } from '../listing.mjs';
import { boundsOf, click, hover, middleOf, scroll, sleep, still } from '../page.mjs';

const scene = {
	name: 'calendar-sync',
	...DESKTOP,
	setup: (session) => showWithFolders(session, 'To do.md', 'list'),
	shoot: (session, out) => shootCalendarSync(session, scene, out),
};

/** Opens PrinceLists' Calendar sync setup in Settings, takes `target`, then closes Settings. */
export async function shootCalendarSync(session, target, out) {
	await checkSettingsInWindow(session);
	const gear = middleOf(await boundsOf(session, '.workspace-sidedock-vault-profile .lucide-settings'));
	await click(session, gear.x, gear.y);
	await sleep(600);
	try {
		const tabs = await boundsOf(session, '.vertical-tab-header-group-container');
		const tab = await boundsOf(session, '.vertical-tab-nav-item', 'PrinceLists');
		if (tab.y + tab.height > tabs.y + tabs.height) {
			await scroll(session, tabs.x + tabs.width / 2, tabs.y + tabs.height / 2, tab.y + tab.height - (tabs.y + tabs.height) + 80);
			await sleep(300);
		}
		const tabNow = middleOf(await boundsOf(session, '.vertical-tab-nav-item', 'PrinceLists'));
		await click(session, tabNow.x, tabNow.y);
		await sleep(600);

		const content = await boundsOf(session, '.vertical-tab-content');
		const heading = await boundsOf(session, '.setting-item-heading .setting-item-name', 'Calendar sync');
		await scroll(session, content.x + content.width / 2, content.y + content.height / 2, Math.max(0, heading.y - content.y - 24));
		await sleep(400);

		const connect = middleOf(await boundsOf(session, '.vertical-tab-content button', 'Connect calendar'));
		await click(session, connect.x, connect.y);
		await sleep(500);

		await hover(session, RESTING_POINT.x, RESTING_POINT.y);
		await sleep(400);
		await still(session, target, out);
	} finally {
		if (await session.evaluate(`!!document.querySelector('.modal.mod-settings')`)) {
			const close = middleOf(await boundsOf(session, '.modal.mod-settings .lucide-x'));
			await click(session, close.x, close.y);
			await sleep(300);
		}
	}
}

async function checkSettingsInWindow(session) {
	const app = await session.evaluate(`(async () => {
		const path = app.vault.configDir + '/app.json';
		if (!(await app.vault.adapter.exists(path))) return {};
		return JSON.parse(await app.vault.adapter.read(path));
	})()`);
	if (app.settingsPopoutWindow !== false) {
		throw new Error('Settings opens in its own window in this vault. Copy the demo vault again, which turns "Open settings in window" off.');
	}
}

export default scene;
