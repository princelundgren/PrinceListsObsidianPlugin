import type { HeadingPlace } from './list-actions';
import { itemAt, type ListModel } from './parse';
import type { TextPlace } from './text-actions';

/** Where the floating "+"'s speed-dial actions insert: New heading and New text. */
export interface AddMenuPlaces {
	heading: HeadingPlace;
	/** null in a list with no items and no headings, where a paragraph would be the list note. */
	text: TextPlace | null;
}

/**
 * Where the floating "+" menu's New heading and New text go: below `selected` when an item is open,
 * otherwise at the top of the list (heading at 'first'; text at the topmost valid text position,
 * directly after the first loose item or under the first heading). `excludeLine`, when set, skips a
 * brand-new empty item that closing the card is about to remove.
 */
export function addMenuPlaces(model: ListModel, selected: number | null, excludeLine: number | null = null): AddMenuPlaces {
	if (selected !== null && selected !== excludeLine && itemAt(model, selected)) {
		return { heading: { afterItem: selected }, text: { afterItem: selected } };
	}
	return { heading: 'first', text: topTextPlace(model, excludeLine) };
}

function topTextPlace(model: ListModel, excludeLine: number | null): TextPlace | null {
	const firstItem = model.sections[0]?.items.find((item) => item.titleLine !== excludeLine);
	if (firstItem) return { afterItem: firstItem.titleLine };
	const firstHeading = model.sections.find((section) => section.headingLine !== null)?.headingLine ?? null;
	return firstHeading !== null ? { underHeading: firstHeading } : null;
}
