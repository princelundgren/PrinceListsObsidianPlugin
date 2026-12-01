// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';

const CARD_TOOLS_CLASS = 'princelists-card-tools';
// card-tools.ts imports Obsidian, which a jsdom test can't resolve, even mocked; its two parts used here stand in.
vi.mock('../../src/view/card-tools', () => ({
	CARD_TOOLS_CLASS,
	toolsOf: (view: PrinceListView) => view.card?.el.querySelector(`.${CARD_TOOLS_CLASS}`) ?? null,
}));

const { floatCardPopover, followCardPopover, refloatCardPopover, registerCardPopoverFollow } = await import('../../src/view/card-float');

// Obsidian gives every node `win` and elements addClass, toggleClass and setCssProps; jsdom has none.
Object.defineProperty(Node.prototype, 'win', { configurable: true, get(this: Node) { return this.ownerDocument?.defaultView; } });
Object.assign(HTMLElement.prototype, {
	addClass(this: HTMLElement, cls: string) { this.classList.add(cls); },
	toggleClass(this: HTMLElement, cls: string, on: boolean) { this.classList.toggle(cls, on); },
	setCssProps(this: HTMLElement, props: Record<string, string>) { for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value); },
});

// jsdom has no ResizeObserver: this one reports a resize when the test says so.
class FakeResizeObserver {
	static all: FakeResizeObserver[] = [];
	targets = new Set<Element>();
	constructor(private readonly callback: () => void) {
		FakeResizeObserver.all.push(this);
	}
	observe(target: Element) { this.targets.add(target); }
	disconnect() { this.targets.clear(); }
	static resize(target: Element) {
		for (const observer of FakeResizeObserver.all) if (observer.targets.has(target)) observer.callback();
	}
	static watching(target: Element) { return FakeResizeObserver.all.some((observer) => observer.targets.has(target)); }
}
vi.stubGlobal('ResizeObserver', FakeResizeObserver);

// jsdom lays nothing out and resolves no custom property, so each box and style is given: the pane
// from 0 to 500 down, 20 of it covered at the bottom; the buttons row from 300 to 330, ending at 700
// across; and a popover 200 wide and `height` high, border box, with a margin of 4 above and below,
// and 6 of padding and 1 of border above and below, whose containing block starts at 40 down and 10
// across, and whose `top` and `left` are the properties set on it. `grow` changes its height.
function setUp({ height = 100, boxSizing = 'border-box', toolsTop = 300 } = {}) {
	const containerEl = document.body.appendChild(document.createElement('div'));
	const listScrollEl = containerEl.appendChild(document.createElement('div'));
	const card = listScrollEl.appendChild(document.createElement('li'));
	const tools = card.appendChild(document.createElement('div'));
	tools.className = CARD_TOOLS_CLASS;
	const popover = tools.appendChild(document.createElement('div'));
	const box = (top: number, right: number, bottom: number, left: number) => ({ top, right, bottom, left, width: right - left, height: bottom - top }) as DOMRect;
	containerEl.getBoundingClientRect = () => box(0, 800, 500, 0);
	tools.getBoundingClientRect = () => box(toolsTop, 700, toolsTop + 30, 400);
	const offset = (name: string) => parseFloat(popover.style.getPropertyValue(name) || '0');
	popover.getBoundingClientRect = () => {
		const top = 40 + offset('--princelists-card-popover-top') + 4;
		const left = 10 + offset('--princelists-card-popover-left');
		return box(top, left + 200, top + height, left);
	};
	vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
		if (el === tools) return { scrollMarginBottom: '20px', direction: 'ltr' } as CSSStyleDeclaration;
		return {
			top: `${offset('--princelists-card-popover-top')}px`,
			left: `${offset('--princelists-card-popover-left')}px`,
			marginTop: '4px',
			marginBottom: '4px',
			paddingTop: '6px',
			paddingBottom: '6px',
			borderTopWidth: '1px',
			borderBottomWidth: '1px',
			boxSizing,
		} as CSSStyleDeclaration;
	});
	const listeners: { el: EventTarget; type: string }[] = [];
	const unloads: (() => void)[] = [];
	const view = {
		register: (unload: () => void) => unloads.push(unload),
		card: { el: card, editor: null },
		containerEl,
		listScrollEl,
		registerDomEvent: (el: EventTarget, type: string, listener: EventListener) => {
			listeners.push({ el, type });
			el.addEventListener(type, listener);
		},
	} as unknown as PrinceListView;
	const placedTop = () => popover.getBoundingClientRect().top - 4;
	const maxHeight = () => popover.style.getPropertyValue('--princelists-card-popover-max-height');
	return {
		view, popover, listScrollEl, listeners, placedTop, maxHeight,
		scrollBy: (dy: number) => (toolsTop -= dy),
		grow: (to: number) => (height = to),
		unload: () => unloads.forEach((unload) => unload()),
	};
}

afterEach(() => {
	vi.restoreAllMocks();
	FakeResizeObserver.all = [];
	document.body.replaceChildren();
});

describe('floatCardPopover', () => {
	test('floats the popover above the buttons, its end at theirs, in the window\'s coordinates', () => {
		const { view, popover, placedTop, maxHeight } = setUp();
		floatCardPopover(view, popover);
		expect(popover.classList.contains('princelists-card-popover-floating')).toBe(true);
		expect(placedTop()).toBe(300 - 108);
		expect(popover.getBoundingClientRect().right).toBe(700);
		expect(popover.style.getPropertyValue('--princelists-card-popover-max-width')).toBe('300px');
		expect(maxHeight()).toBe('none');
	});

	test('cuts a popover taller than the pane to its height less the margin, the pane less the covered 20', () => {
		const { view, popover, placedTop, maxHeight } = setUp({ height: 600 });
		floatCardPopover(view, popover);
		expect(placedTop()).toBe(0);
		expect(maxHeight()).toBe(`${480 - 8}px`);
	});

	test('takes the padding and border out of the cut where max-height sizes the content box', () => {
		const { view, popover, maxHeight } = setUp({ height: 600, boxSizing: 'content-box' });
		floatCardPopover(view, popover);
		expect(maxHeight()).toBe(`${480 - 8 - 14}px`);
	});
});

describe('following the buttons', () => {
	test('moves the popover with its buttons as the list scrolls', () => {
		const { view, popover, listScrollEl, placedTop, scrollBy } = setUp();
		registerCardPopoverFollow(view);
		floatCardPopover(view, popover);
		scrollBy(50);
		listScrollEl.dispatchEvent(new Event('scroll'));
		expect(placedTop()).toBe(300 - 108 - 50);
	});

	test('stops at the pane\'s edge as its buttons scroll out, and comes back with them', () => {
		const { view, popover, listScrollEl, placedTop, scrollBy } = setUp();
		registerCardPopoverFollow(view);
		floatCardPopover(view, popover);
		scrollBy(250);
		listScrollEl.dispatchEvent(new Event('scroll'));
		expect(placedTop()).toBe(0);
		scrollBy(-550);
		listScrollEl.dispatchEvent(new Event('scroll'));
		expect(placedTop()).toBe(480 - 108);
		scrollBy(300);
		listScrollEl.dispatchEvent(new Event('scroll'));
		expect(placedTop()).toBe(300 - 108);
	});

	test('moves the popover with its buttons after a redraw, which fires no scroll', () => {
		const { view, popover, placedTop, scrollBy } = setUp();
		floatCardPopover(view, popover);
		scrollBy(30);
		followCardPopover(view);
		expect(placedTop()).toBe(300 - 108 - 30);
	});

	test('places an open popover afresh, on the side that now has room, as the pane resizes', () => {
		const { view, popover, placedTop, scrollBy } = setUp();
		floatCardPopover(view, popover);
		scrollBy(200);
		refloatCardPopover(view);
		expect(placedTop()).toBe(130);
	});

	test('listens to the list\'s scroll through the view, so it ends when the view unloads', () => {
		const { view, listScrollEl, listeners } = setUp();
		registerCardPopoverFollow(view);
		expect(listeners).toEqual([{ el: listScrollEl, type: 'scroll' }]);
	});

	test('leaves a popover alone once it is closed', () => {
		const { view, popover, placedTop, scrollBy } = setUp();
		floatCardPopover(view, popover);
		const top = placedTop();
		popover.remove();
		scrollBy(50);
		followCardPopover(view);
		refloatCardPopover(view);
		expect(placedTop()).toBe(top);
	});
});

describe('a popover that changes size while open', () => {
	test('keeps its bottom edge on the buttons\' top as it grows above them', () => {
		const { view, popover, placedTop, grow } = setUp();
		floatCardPopover(view, popover);
		grow(150);
		FakeResizeObserver.resize(popover);
		expect(placedTop() + 158).toBe(300);
	});

	test('stays inside the pane as it grows, moving to the side with room', () => {
		const { view, popover, placedTop, grow } = setUp({ toolsTop: 100 });
		floatCardPopover(view, popover);
		expect(placedTop()).toBe(130);
		grow(400);
		FakeResizeObserver.resize(popover);
		expect(placedTop()).toBeGreaterThanOrEqual(0);
		expect(placedTop() + 408).toBeLessThanOrEqual(480);
	});

	test('stops watching the last popover once another opens while it\'s still there', () => {
		const { view, popover } = setUp();
		floatCardPopover(view, popover);
		const next = popover.parentElement!.appendChild(document.createElement('div'));
		next.getBoundingClientRect = () => popover.getBoundingClientRect();
		floatCardPopover(view, next);
		expect(popover.isConnected).toBe(true);
		expect(FakeResizeObserver.watching(popover)).toBe(false);
		expect(FakeResizeObserver.watching(next)).toBe(true);
	});

	test('stops watching it once it closes, and when the view unloads', () => {
		const { view, popover, unload } = setUp();
		registerCardPopoverFollow(view);
		floatCardPopover(view, popover);
		popover.remove();
		FakeResizeObserver.resize(popover);
		expect(FakeResizeObserver.watching(popover)).toBe(false);
		// A popover opened next, measured as the first.
		const next = document.querySelector(`.${CARD_TOOLS_CLASS}`)!.appendChild(document.createElement('div'));
		next.getBoundingClientRect = () => popover.getBoundingClientRect();
		floatCardPopover(view, next);
		expect(FakeResizeObserver.watching(next)).toBe(true);
		unload();
		expect(FakeResizeObserver.watching(next)).toBe(false);
	});
});
