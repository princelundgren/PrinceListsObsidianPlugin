// @vitest-environment jsdom
import './obsidian-dom';
import { expect, test, vi } from 'vitest';
import type { RowDragHost } from '../../src/view/drag-host';

vi.mock('../../src/view/render-list', () => ({
	forgetDrawn: () => {},
	HEADING_CLASS: 'princelists-heading',
	ITEM_CLASS: 'princelists-item',
	LINE_ATTR: 'data-princelists-line',
	lineOf: () => null,
	ROWS_DRAG: true,
	TEXT_CLASS: 'princelists-text',
}));
vi.mock('../../src/view/drag-host', () => ({ carry: () => null, COUNT_ATTR: 'data-count', liftInPlace: () => {} }));
vi.mock('../../src/view/move', () => ({ aimCarried: () => null, markDrop: () => null, shownRows: () => [] }));

const { enableMouseDrag } = await import('../../src/view/drag-mouse');

// A text and an item, each with a link in it, in a list whose mouse drag is on.
function setUp() {
	const rowsEl = document.body.appendChild(document.createElement('div'));
	const row = (cls: string) => {
		const el = rowsEl.appendChild(document.createElement('div'));
		el.classList.add(cls);
		return el.appendChild(document.createElement('a'));
	};
	const component = { registerDomEvent: (el: HTMLElement, type: string, listener: EventListener) => el.addEventListener(type, listener), register: () => {} };
	enableMouseDrag({ component, rowsEl } as unknown as RowDragHost);
	return { textLink: row('princelists-text'), itemLink: row('princelists-item') };
}

test('a press on a link in a text lets the text drag, not the link', () => {
	const { textLink } = setUp();
	textLink.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
	expect(textLink.getAttribute('draggable')).toBe('false');
});

test('a link in an item\'s title still drags as itself', () => {
	const { itemLink } = setUp();
	itemLink.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
	expect(itemLink.getAttribute('draggable')).toBeNull();
});
