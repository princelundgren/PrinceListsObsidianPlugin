import { floatCardPopover } from './card-float';
import type { PrinceListView } from './list-view';

/** The open card's row under its notes: its tag line, then the tag, star, repeat, day and ⋯ buttons. */
export const CARD_TOOLS_CLASS = 'princelists-card-tools';

/**
 * Scrolls the open card's buttons into view, as far as needed, then runs `then`. Without a card it
 * only runs `then`; if the card closes before its notes editor measures, neither runs.
 */
export function revealCardTools(view: PrinceListView, then: () => void): void {
	afterNotesLayout(view, () => toolsOf(view)?.scrollIntoView({ block: 'nearest' }), then);
}

/**
 * Floats `popover`, an element in the open card's buttons row, over the pane once the notes editor
 * has laid out (`floatCardPopover`), so the list doesn't move.
 */
export function placeCardPopover(view: PrinceListView, popover: HTMLElement): void {
	afterNotesLayout(view, () => {}, () => floatCardPopover(view, popover));
}

/**
 * Runs `read`, which may scroll but not change the page, once the notes editor has laid out its lines,
 * which can still move the buttons of a card just opened; then `then`. The editor runs a measure
 * request's read before writing its new heights, so the second request reads after them.
 */
function afterNotesLayout(view: PrinceListView, read: () => void, then: () => void): void {
	const editor = view.card?.editor;
	if (!editor) {
		read();
		then();
		return;
	}
	editor.requestMeasure({ read: () => null, write: () => editor.requestMeasure({ read, write: then }) });
}

/** The open card's buttons row, or null without an open card. */
export function toolsOf(view: PrinceListView): HTMLElement | null {
	return view.card?.el.querySelector<HTMLElement>(`.${CARD_TOOLS_CLASS}`) ?? null;
}
