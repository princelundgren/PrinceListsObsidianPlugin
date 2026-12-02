import type { PrinceListView } from './list-view';

/** The open card's tags and, while it's open, its tag field, before the buttons. */
export const CARD_TAG_LINE_CLASS = 'princelists-card-tag-line';
/** The open card's buttons, after its tag line. */
export const CARD_BUTTONS_CLASS = 'princelists-card-buttons';
const TAGS_ABOVE_CLASS = 'princelists-tags-above';

const watching = new WeakMap<PrinceListView, ResizeObserver>();

/** Stops watching the open card's tag line when the view unloads. Call it once, as the view opens. */
export function registerCardTagLine(view: PrinceListView): void {
	view.register(() => stopCardTagLine(view));
}

/**
 * Marks `tools`, the open card's row under its notes, while its tag line sits above the buttons
 * rather than beside them, and keeps the mark true as the row changes size, which it does whenever
 * the line moves. Call it once the card is in the page, so the watcher is its window's.
 */
export function watchCardTagLine(view: PrinceListView, tools: HTMLElement): void {
	stopCardTagLine(view);
	// lib.dom declares ResizeObserver on the global, not on Window; tools.win is the window it's in.
	const win = tools.win as Window & { ResizeObserver: typeof ResizeObserver };
	const watcher = new win.ResizeObserver(() => markTagsAbove(tools));
	watcher.observe(tools);
	watching.set(view, watcher);
}

/** Stops watching the card's tag line, as the card closes. */
export function stopCardTagLine(view: PrinceListView): void {
	watching.get(view)?.disconnect();
	watching.delete(view);
}

// The mark changes only the line's alignment, never where the row breaks, so it can't move the line.
function markTagsAbove(tools: HTMLElement): void {
	const line = tools.querySelector<HTMLElement>(`.${CARD_TAG_LINE_CLASS}`);
	const buttons = tools.querySelector<HTMLElement>(`.${CARD_BUTTONS_CLASS}`);
	if (!line || !buttons) return;
	tools.toggleClass(TAGS_ABOVE_CLASS, line.offsetHeight > 0 && line.offsetTop + line.offsetHeight <= buttons.offsetTop);
}
