import type { Menu } from 'obsidian';
import type { TrackedLine } from '../core/editing';
import { openMoveSectionToList } from '../obsidian/move-section-to-list';
import { hasOtherLists, openMoveToList } from '../obsidian/move-to-list';
import {
	COPY_ICON,
	copyItems,
	copyTextBlock,
	CUT_ICON,
	cutItems,
	cutTextBlock,
	DUPLICATE_ICON,
	duplicateOpenItem,
	MOVE_HEADING_ICON,
	MOVE_LIST_ICON,
	openSingleMoveHeadingMenu,
	PASTE_ICON,
	pasteAt,
} from './clipboard-actions';
import { atLine, onMenuHide } from './menu-anchor';
import { copySection, cutSection, duplicateSection } from './section-clip-actions';
import type { SelectionHost } from './selection-host';
import { listHasHeadings } from './selection-menu';
import { SHARE_ICON, shareItem } from './share-actions';

export interface ItemClipMenuOptions {
	isOpenCard?: boolean;
	onDuplicate?: (line: number) => void;
	onDeferFocus?: (register: (cb: () => void) => void) => void;
}

/**
 * Adds Move to…, Cut, Copy, Paste below, Duplicate and Share to an item's menu in either
 * PrinceListView or a top-level embedded ListBlock.
 */
export function addItemClipAndMoveEntries(
	view: SelectionHost,
	anchor: TrackedLine,
	menu: Menu,
	anchorEl: HTMLElement,
	options: ItemClipMenuOptions = {},
): void {
	const isOpenCard = Boolean(options.isOpenCard);
	const file = view.file;
	const hasHeadings = listHasHeadings(view);
	const otherLists = hasOtherLists(view.app, file?.path ?? null);
	if (hasHeadings || otherLists) {
		menu.addItem((entry) =>
			entry
				.setTitle('Move to…')
				.setIcon(MOVE_HEADING_ICON)
				.onClick(
					atLine(anchor, (line) => {
						let restore: (() => void) | undefined;
						options.onDeferFocus?.((cb) => {
							restore = cb;
						});
						if (hasHeadings) {
							onMenuHide(menu, () => {
								if (view.viewClosed || view.file !== file) {
									restore?.();
									return;
								}
								openSingleMoveHeadingMenu(view, line, anchorEl, {
									closeOpenCard: isOpenCard,
									includeMoveToList: otherLists,
									onMoveToList: (currentLine) => openMoveToList(view, [currentLine], { onFinish: () => restore?.() }),
									onClose: () => restore?.(),
								});
							});
						} else {
							onMenuHide(menu, () => {
								if (view.viewClosed || view.file !== file) {
									restore?.();
									return;
								}
								openMoveToList(view, [line], { onFinish: () => restore?.() });
							});
						}
					}),
				),
		);
	}
	menu.addItem((entry) =>
		entry
			.setTitle('Cut')
			.setIcon(CUT_ICON)
			.onClick(
				atLine(anchor, (line) => {
					let restore: (() => void) | undefined;
					options.onDeferFocus?.((cb) => {
						restore = cb;
					});
					void cutItems(view, [line], { onFinish: () => restore?.() });
				}),
			),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Copy')
			.setIcon(COPY_ICON)
			.onClick(atLine(anchor, (line) => void copyItems(view, [line]))),
	);
	if (!isOpenCard) {
		menu.addItem((entry) =>
			entry
				.setTitle('Paste below')
				.setIcon(PASTE_ICON)
				.onClick(atLine(anchor, (line) => void pasteAt(view, { after: line }))),
		);
	}
	if (options.onDuplicate) {
		const onDuplicate = options.onDuplicate;
		menu.addItem((entry) =>
			entry
				.setTitle('Duplicate')
				.setIcon(DUPLICATE_ICON)
				.onClick(
					atLine(anchor, (line) => {
						if (isOpenCard) void duplicateOpenItem(view, line, onDuplicate);
						else onDuplicate(line);
					}),
				),
		);
	}
	menu.addItem((entry) =>
		entry
			.setTitle('Share')
			.setIcon(SHARE_ICON)
			.onClick(atLine(anchor, (line) => void shareItem(view, line))),
	);
	menu.addSeparator();
}

/** Adds Cut, Copy, Paste below and Duplicate to a text block's menu. */
export function addTextClipEntries(
	view: SelectionHost,
	anchor: TrackedLine,
	menu: Menu,
	onDuplicate: (start: number) => void,
	onDeferFocus?: (register: (cb: () => void) => void) => void,
): void {
	menu.addItem((entry) =>
		entry
			.setTitle('Cut')
			.setIcon(CUT_ICON)
			.onClick(
				atLine(anchor, (start) => {
					let restore: (() => void) | undefined;
					onDeferFocus?.((cb) => {
						restore = cb;
					});
					void cutTextBlock(view, start, { onFinish: () => restore?.() });
				}),
			),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Copy')
			.setIcon(COPY_ICON)
			.onClick(atLine(anchor, (start) => void copyTextBlock(view, start))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Paste below')
			.setIcon(PASTE_ICON)
			.onClick(atLine(anchor, (start) => void pasteAt(view, { afterText: start }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Duplicate')
			.setIcon(DUPLICATE_ICON)
			.onClick(atLine(anchor, onDuplicate)),
	);
	menu.addSeparator();
}

/**
 * Adds Move section to list…, Cut section, Copy section, Paste, Duplicate section and Share section
 * to a heading's menu in either PrinceListView or a top-level embedded ListBlock.
 */
export function addSectionClipAndMoveEntries(
	view: SelectionHost,
	anchor: TrackedLine,
	menu: Menu,
	onDeferFocus?: (register: (cb: () => void) => void) => void,
	onShareSection?: (line: number) => void,
): void {
	const file = view.file;
	if (hasOtherLists(view.app, file?.path ?? null)) {
		menu.addItem((entry) =>
			entry
				.setTitle('Move section to list…')
				.setIcon(MOVE_LIST_ICON)
				.onClick(
					atLine(anchor, (line) => {
						let restore: (() => void) | undefined;
						onDeferFocus?.((cb) => {
							restore = cb;
						});
						onMenuHide(menu, () => {
							if (view.viewClosed || view.file !== file) {
								restore?.();
								return;
							}
							openMoveSectionToList(view, line, { onFinish: () => restore?.() });
						});
					}),
				),
		);
	}
	menu.addItem((entry) =>
		entry
			.setTitle('Cut section')
			.setIcon(CUT_ICON)
			.onClick(
				atLine(anchor, (line) => {
					let restore: (() => void) | undefined;
					onDeferFocus?.((cb) => {
						restore = cb;
					});
					void cutSection(view, line, { onFinish: () => restore?.() });
				}),
			),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Copy section')
			.setIcon(COPY_ICON)
			.onClick(atLine(anchor, (line) => void copySection(view, line))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Paste')
			.setIcon(PASTE_ICON)
			.onClick(atLine(anchor, (line) => void pasteAt(view, { firstUnder: line }))),
	);
	menu.addItem((entry) =>
		entry
			.setTitle('Duplicate section')
			.setIcon(DUPLICATE_ICON)
			.onClick(atLine(anchor, (line) => duplicateSection(view, line))),
	);
	if (onShareSection) {
		menu.addItem((entry) =>
			entry
				.setTitle('Share section')
				.setIcon(SHARE_ICON)
				.onClick(atLine(anchor, onShareSection)),
		);
	}
	menu.addSeparator();
}
