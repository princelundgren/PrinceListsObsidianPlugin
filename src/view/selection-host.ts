import type { OwnEdit } from '../core/follow';
import type { HeadingPlace, ItemPlace } from '../core/list-actions';
import type { RowSelection } from '../core/selection';
import type { TextPlace } from '../core/text-actions';
import type { CardHost } from './card-host';

/** What multi-row selection, the action bar, and group actions need from a list view or embedded block. */
export interface SelectionHost extends CardHost {
	readonly selection: RowSelection;
	selecting: boolean;
	/** The element holding the drawn rows and headings. */
	readonly selectionRowsEl: HTMLElement;
	/** The element that takes focus when selecting starts or a card closes for selection. */
	readonly selectionFocusEl: HTMLElement;
	/** Optional inner sizer element counted as empty space on clicks (list view only). */
	readonly listSizerEl?: HTMLElement;
	/** Called when selection state changes and the action bar or buttons should sync. */
	onSelectionChange(): void;
	/** Offers an Undo notice after a group action writes `after` from `before`. */
	offerGroupUndo(message: string, before: string, after: string, edit: OwnEdit): void;
	/** Adds a new item at `place` (after selection ends). */
	addItemAt(place: ItemPlace): void;
	/** Adds a new heading at `place` (after selection ends). */
	addHeadingAt(place: HeadingPlace): void;
	/** Opens a new text editor at `place` (after selection ends). */
	openNewTextAt(place: TextPlace): void;
}
