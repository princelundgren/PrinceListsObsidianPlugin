// @vitest-environment jsdom
import './obsidian-dom';
import { expect, test, vi } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';

vi.mock('obsidian', () => ({ setIcon: () => {}, Notice: class {}, Modal: class {} }));
vi.mock('../../src/obsidian/marker', () => ({ contentStartLine: () => 0 }));
vi.mock('../../src/view/group-write', () => ({ queueGroupAction: () => {} }));
vi.mock('../../src/view/heading-field', () => ({ NAME_REFUSED_NOTICE: '' }));
vi.mock('../../src/view/tag-suggest', () => ({ TagSuggest: class { close() {} }, stripTagOrder: () => [] }));
vi.mock('../../src/view/select', () => ({ focusList: () => {} }));
vi.mock('../../src/view/dom', () => ({ addHiddenLabel: (el: HTMLElement) => el.createSpan(), targetOf: () => null }));

const { buildTagsPopover } = await import('../../src/view/tags-popover');
const { openSelectionTagPopover } = await import('../../src/view/selection-tag-popover');

// jsdom lays nothing out, so the bar is given a 400 px wide box in a 440 px wide, 600 px high view.
function rect(top: number, right: number, bottom: number, left: number): DOMRect {
	return { top, right, bottom, left, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) };
}

function openOnBar() {
	const containerEl = createDiv();
	containerEl.getBoundingClientRect = () => rect(0, 440, 600, 0);
	const bar = containerEl.createDiv();
	bar.getBoundingClientRect = () => rect(500, 420, 560, 20);
	bar.scrollIntoView = () => {};
	const more = bar.createEl('button');
	document.body.append(containerEl);
	const view = {
		containerEl,
		listScrollEl: createDiv(),
		text: '- [ ] Milk\n',
		selection: { lines: () => [0] },
		registerDomEvent: (el: HTMLElement, type: string, listener: EventListener) => el.addEventListener(type, listener),
	} as unknown as PrinceListView;
	buildTagsPopover(view);
	openSelectionTagPopover(view, bar, more);
	return { containerEl, more };
}

test('the selection\'s tag popover is as wide as the bar, and Escape sends focus back to More', () => {
	const { containerEl, more } = openOnBar();
	const popover = containerEl.querySelector<HTMLElement>('.princelists-selection-tag-popover')!;

	expect(popover.style.getPropertyValue('--princelists-tag-popover-width')).toBe('400px');

	popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

	expect(document.activeElement).toBe(more);
});
