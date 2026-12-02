// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';
import type { PrinceListView } from '../../src/view/list-view';
import { stopCardTagLine, watchCardTagLine } from '../../src/view/card-tag-line';

// jsdom lays nothing out and has no ResizeObserver: each test places the line and the buttons by hand
// and runs the watcher's callback itself, as a resize would.
let resized: (() => void) | null = null;
let disconnected = 0;
class FakeResizeObserver {
	constructor(callback: () => void) { resized = callback; }
	observe() {}
	disconnect() { disconnected++; }
}
Object.defineProperty(Node.prototype, 'win', { configurable: true, get() { return { ResizeObserver: FakeResizeObserver }; } });
Object.assign(HTMLElement.prototype, {
	toggleClass(this: HTMLElement, cls: string, on: boolean) { this.classList.toggle(cls, on); },
});

function place(el: HTMLElement, top: number, height: number) {
	Object.defineProperty(el, 'offsetTop', { configurable: true, value: top });
	Object.defineProperty(el, 'offsetHeight', { configurable: true, value: height });
}

function cardTools() {
	const tools = document.body.appendChild(document.createElement('div'));
	const line = tools.appendChild(document.createElement('div'));
	line.className = 'princelists-card-tag-line';
	const buttons = tools.appendChild(document.createElement('div'));
	buttons.className = 'princelists-card-buttons';
	const view = {} as PrinceListView;
	watchCardTagLine(view, tools);
	return { view, tools, line, buttons };
}

afterEach(() => {
	document.body.replaceChildren();
	resized = null;
	disconnected = 0;
});

describe("the card's tag line", () => {
	test('is marked as above the buttons while it ends before their line starts', () => {
		const { tools, line, buttons } = cardTools();
		place(line, 0, 28);
		place(buttons, 32, 28);
		resized?.();
		expect(tools.classList.contains('princelists-tags-above')).toBe(true);
	});

	// Centered on one line, a shorter line starts below the buttons' top and ends above their bottom.
	test('is not marked while it shares the buttons\' line', () => {
		const { tools, line, buttons } = cardTools();
		place(line, 2, 24);
		place(buttons, 0, 28);
		resized?.();
		expect(tools.classList.contains('princelists-tags-above')).toBe(false);
	});

	test('loses the mark once it fits beside the buttons again', () => {
		const { tools, line, buttons } = cardTools();
		place(line, 0, 28);
		place(buttons, 32, 28);
		resized?.();
		place(line, 2, 24);
		place(buttons, 0, 28);
		resized?.();
		expect(tools.classList.contains('princelists-tags-above')).toBe(false);
	});

	test('is not marked while hidden, with neither a tag nor the field', () => {
		const { tools, line, buttons } = cardTools();
		place(line, 0, 0);
		place(buttons, 0, 28);
		resized?.();
		expect(tools.classList.contains('princelists-tags-above')).toBe(false);
	});

	test('stops being watched when the card closes, and when another card opens', () => {
		const { view, tools } = cardTools();
		watchCardTagLine(view, tools);
		expect(disconnected).toBe(1);
		stopCardTagLine(view);
		expect(disconnected).toBe(2);
	});
});
