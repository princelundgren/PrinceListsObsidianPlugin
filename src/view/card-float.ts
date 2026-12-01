import { placePopover } from '../core/popover-place';
import { toolsOf } from './card-tools';
import type { PrinceListView } from './list-view';

const FLOATING_CLASS = 'princelists-card-popover-floating';

/**
 * Floats `popover`, an element in the open card's buttons row, over the pane without scrolling the
 * list: `placePopover` places it against the row, inside the pane and clear of what covers the
 * list's bottom, no wider than the row. Nothing happens once the popover or the card is gone.
 */
export function floatCardPopover(view: PrinceListView, popover: HTMLElement): void {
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
	const pane = view.containerEl.getBoundingClientRect();
	// The buttons' own scroll margin is what covers the list's bottom: the status bar, mobile's
	// navigation bar and the floating "+".
	const toolsStyle = tools.win.getComputedStyle(tools);
	const bounds = { top: pane.top, right: pane.right, bottom: pane.bottom - parseFloat(toolsStyle.scrollMarginBottom), left: pane.left };
	const end = toolsStyle.direction === 'rtl' ? 'left' : 'right';
	const place = placePopover(anchor, { width: rect.width, height: rect.height + marginBlock }, bounds, end);
	popover.setCssProps({
		'--princelists-card-popover-top': `${place.top - origin.top}px`,
		'--princelists-card-popover-left': `${place.left - origin.left}px`,
		'--princelists-card-popover-max-height': place.maxHeight === null ? 'none' : `${place.maxHeight - marginBlock - frameHeight(style)}px`,
	});
}

// What max-height leaves out of the box: its padding and border, unless it sizes the border box.
function frameHeight(style: CSSStyleDeclaration): number {
	if (style.boxSizing === 'border-box') return 0;
	return [style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth].reduce((sum, px) => sum + parseFloat(px), 0);
}
