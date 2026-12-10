import type { Menu } from 'obsidian';
import { SCHEDULE_ICON } from '../constants';
import { isGalleryList, isListText } from '../obsidian/marker';
import { openSchedule } from '../obsidian/open-schedule';
import { openAsMarkdown } from '../obsidian/switch';
import { PASTE_ICON, pasteAt } from './clipboard-actions';
import { addStarredOnlyItem, toggleStarredOnly } from './filter';
import { toggleGalleryView } from './gallery-toggle';
import { openListTags } from './list-tags';
import { addSortMenuItem } from './list-sort';
import type { PrinceListView } from './list-view';
import { SHARE_ICON, shareList } from './share-actions';

/** Adds the list's items to its pane menu, after Obsidian's own. */
export function addListPaneItems(view: PrinceListView, menu: Menu): void {
	if (isListText(view.text)) {
		menu.addItem((item) =>
			item
				.setTitle('Paste')
				.setIcon(PASTE_ICON)
				.onClick(() => void pasteAt(view, 'first')),
		);
		menu.addItem((item) =>
			item
				.setTitle('Share')
				.setIcon(SHARE_ICON)
				.onClick(() => void shareList(view)),
		);
		menu.addItem((item) => item.setTitle('Tag list…').setIcon('tag').onClick(() => openListTags(view)));
		menu.addItem((item) =>
			item
				.setTitle('Gallery view')
				.setIcon('layout-grid')
				.setChecked(isGalleryList(view.text))
				.onClick(() => toggleGalleryView(view)),
		);
		menu.addItem((item) =>
			item
				.setTitle('Show archived items')
				.setIcon('archive')
				.setChecked(view.showArchived)
				.onClick(() => view.toggleArchived()),
		);
		addStarredOnlyItem(menu, view.starredOnly, () => toggleStarredOnly(view));
		addSortMenuItem(view, menu);
	}
	menu.addItem((item) =>
		item
			.setTitle('Open schedule')
			.setIcon(SCHEDULE_ICON)
			.onClick(() => void openSchedule(view.app.workspace)),
	);
	menu.addItem((item) =>
		item
			.setTitle('Open as Markdown')
			.setIcon('file-text')
			.onClick(() => {
				if (view.file) void openAsMarkdown(view.leaf, view.file);
			}),
	);
}
