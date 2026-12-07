import { placePopover } from '../core/popover-place';
import type { CardHost } from './card-host';
import { toolsOf } from './card-tools';
import type { PrinceListView } from './list-view';

const FLOATING_CLASS = 'princelists-card-popover-floating';

/**
 * The card's popover floating over the pane: what watches its size; the top of its buttons when it
 * was last placed or moved; the `top` that keeps it against them; and the least and greatest `top`
 * that keep it inside the pane.
 */
interface Floating {
	el: HTMLElement;
	resized: ResizeObserver;
	anchorTop: number;
	attachedTop: number;
	minTop: number;
	maxTop: number;
}

const floating = new WeakMap<CardHost, Floating>();

/**
 * Moves the floating popover with its buttons, as the list scrolls or redraws, on the side it opened
 * on. Where they leave the pane it stops at the pane's edge, and comes back with them.
 */
export function followCardPopover(view: CardHost): void {
	const open = openFloating(view);
	if (!open) return;
	const tools = toolsOf(view);
	if (!tools) return;
	const anchorTop = tools.getBoundingClientRect().top;
	open.attachedTop += anchorTop - open.anchorTop;
	open.anchorTop = anchorTop;
	setTop(open);
}

/** Places the floating popover again, its side and size too, as after the pane or the popover resizes. */
export function refloatCardPopover(view: CardHost): void {
	const open = openFloating(view);
	if (open) floatCardPopover(view, open.el);
}

/**
 * Makes the floating popover follow its buttons as the list scrolls, and stops watching its size
 * when the view unloads. Call it once, as the view opens.
 */
export function registerCardPopoverFollow(view: PrinceListView): void {
	view.registerDomEvent(view.listScrollEl, 'scroll', () => followCardPopover(view));
	if (view.contentEl) {
		view.registerDomEvent(
			view.contentEl,
			'scroll',
			(evt) => {
				if (evt.target !== view.listScrollEl) followCardPopover(view);
			},
			{ capture: true },
		);
	}
	view.register(() => floating.get(view)?.resized.disconnect());
}

export function registerCardPopoverCleanup(view: CardHost): void {
	view.register(() => floating.get(view)?.resized.disconnect());
}

/**
 * Floats `popover`, an element in the open card's buttons row, over the pane without scrolling the
 * list: `placePopover` places it against the row, inside the pane and clear of what covers the
 * list's bottom, no wider than the row. Then it follows the row, and is placed again whenever its
 * size changes, until it closes. Nothing happens once the popover or the card is gone.
 */
export function floatCardPopover(view: CardHost, popover: HTMLElement): void {
	const tools = toolsOf(view);
	if (!tools || !popover.isConnected) return;
	popover.addClass(FLOATING_CLASS);
	const anchor = tools.getBoundingClientRect();
	popover.setCssProps({ '--princelists-card-popover-max-width': `${anchor.width}px`, '--princelists-card-popover-max-height': 'none' });
	const style = popover.win.getComputedStyle(popover);
	const rect = popover.getBoundingClientRect();
	// Its offsets are from its containing block, which an ancestor in the view or in Obsidian's
	// workspace establishes, so that block's origin is measured from where the popover is.
	const marginTop = parseFloat(style.marginTop);
	const marginBlock = marginTop + parseFloat(style.marginBottom);
	const origin = { top: rect.top - marginTop - parseFloat(style.top), left: rect.left - parseFloat(style.left) };
	const pane = view.popoverBounds?.() ?? view.containerEl.getBoundingClientRect();
	// The buttons' own scroll margin is what covers the list's bottom: the status bar, mobile's
	// navigation bar and the floating "+".
	const toolsStyle = tools.win.getComputedStyle(tools);
	const bounds = { top: pane.top, right: pane.right, bottom: pane.bottom - parseFloat(toolsStyle.scrollMarginBottom), left: pane.left };
	const end = toolsStyle.direction === 'rtl' ? 'left' : 'right';
	const height = rect.height + marginBlock;
	const place = placePopover(anchor, { width: rect.width, height }, bounds, end);
	popover.setCssProps({
		'--princelists-card-popover-left': `${place.left - origin.left}px`,
		'--princelists-card-popover-max-height': place.maxHeight === null ? 'none' : `${place.maxHeight - marginBlock - frameHeight(style)}px`,
	});
	const open = {
		el: popover,
		resized: watchSize(view, popover),
		anchorTop: anchor.top,
		attachedTop: place.top - origin.top,
		minTop: bounds.top - origin.top,
		maxTop: bounds.bottom - (place.maxHeight ?? height) - origin.top,
	};
	floating.set(view, open);
	setTop(open);
}

// A popover placed again keeps its watcher; one opened anew replaces the last one's.
function watchSize(view: CardHost, popover: HTMLElement): ResizeObserver {
	const last = floating.get(view);
	if (last?.el === popover) return last.resized;
	last?.resized.disconnect();
	// lib.dom declares ResizeObserver on the global, not on Window; popover.win is the window it's in.
	const win = popover.win as Window & { ResizeObserver: typeof ResizeObserver };
	const resized = new win.ResizeObserver(() => refloatCardPopover(view));
	resized.observe(popover);
	return resized;
}

function setTop(open: Floating): void {
	open.el.setCssProps({ '--princelists-card-popover-top': `${Math.min(Math.max(open.attachedTop, open.minTop), open.maxTop)}px` });
}

// What max-height leaves out of the box: its padding and border, unless it sizes the border box.
function frameHeight(style: CSSStyleDeclaration): number {
	if (style.boxSizing === 'border-box') return 0;
	return [style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth].reduce((sum, px) => sum + parseFloat(px), 0);
}

function openFloating(view: CardHost): Floating | null {
	const open = floating.get(view);
	if (open?.el.isConnected) return open;
	open?.resized.disconnect();
	floating.delete(view);
	return null;
}
