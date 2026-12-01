import { describe, expect, test, vi } from 'vitest';
import type { App, Component, WorkspaceLeaf } from 'obsidian';
import { onTabFocus } from '../../src/view/tab-focus';

// A list block's element and its tab-focus listener. active-leaf-change, a tab's
// page and Obsidian's onNodeInserted are played by hand: the block is on a tab's page once inserted.
function setUp() {
	let leafChanged: (leaf: WorkspaceLeaf | null) => void = () => {};
	const unloads: (() => void)[] = [];
	const component = {
		registerEvent: () => {},
		register: (unload: () => void) => unloads.push(unload),
	} as unknown as Component;
	const app = {
		workspace: {
			on: (_name: string, callback: (leaf: WorkspaceLeaf | null) => void) => (leafChanged = callback),
		},
	} as unknown as App;
	const inserted = new Set<() => void>();
	const pages = new Map<WorkspaceLeaf, Set<HTMLElement>>();
	const el = {
		onNodeInserted: (listener: () => void) => {
			inserted.add(listener);
			return () => inserted.delete(listener);
		},
	} as unknown as HTMLElement;
	const returned = vi.fn();
	onTabFocus(component, app, el, returned);

	const tab = () => {
		const page = new Set<HTMLElement>();
		const containerEl = { contains: (node: HTMLElement) => page.has(node) };
		const leaf = { view: { containerEl } } as unknown as WorkspaceLeaf;
		pages.set(leaf, page);
		return leaf;
	};
	const insert = (leaf: WorkspaceLeaf) => {
		for (const page of pages.values()) page.delete(el);
		pages.get(leaf)?.add(el);
		for (const listener of [...inserted]) listener();
	};
	return {
		leafChanged: (leaf: WorkspaceLeaf | null) => leafChanged(leaf),
		returned,
		tab,
		insert,
		unload: () => unloads.forEach((unload) => unload()),
	};
}

describe('onTabFocus', () => {
	test('answers at once when its tab gets focus with the block on the page, as in editing view', () => {
		const { leafChanged, returned, tab, insert } = setUp();
		const leaf = tab();
		insert(leaf);
		leafChanged(leaf);
		expect(returned).toHaveBeenCalledTimes(1);
		insert(leaf);
		expect(returned).toHaveBeenCalledTimes(1);
	});

	test("answers once its note's tab puts the block back on the page, as reading view does after focus", () => {
		const { leafChanged, returned, tab, insert } = setUp();
		const leaf = tab();
		leafChanged(leaf);
		expect(returned).not.toHaveBeenCalled();
		insert(leaf);
		expect(returned).toHaveBeenCalledTimes(1);
	});

	test('waits through the block coming back in a tab that has no focus', () => {
		const { leafChanged, returned, tab, insert } = setUp();
		const focused = tab();
		const beside = tab();
		leafChanged(focused);
		insert(beside);
		expect(returned).not.toHaveBeenCalled();
		insert(focused);
		expect(returned).toHaveBeenCalledTimes(1);
	});

	test('answers a focus once, not again when the block comes back on the page later', () => {
		const { leafChanged, returned, tab, insert } = setUp();
		const leaf = tab();
		leafChanged(leaf);
		insert(leaf);
		insert(leaf);
		expect(returned).toHaveBeenCalledTimes(1);
	});

	test('stops waiting for the block when another tab gets focus first', () => {
		const { leafChanged, returned, tab, insert } = setUp();
		const leaf = tab();
		leafChanged(leaf);
		leafChanged(tab());
		insert(leaf);
		expect(returned).not.toHaveBeenCalled();
	});

	test('stops waiting for the block when it unloads', () => {
		const { leafChanged, returned, tab, insert, unload } = setUp();
		const leaf = tab();
		leafChanged(leaf);
		unload();
		insert(leaf);
		expect(returned).not.toHaveBeenCalled();
	});

	test('answers nothing when another tab of its note gets focus while the block shows beside it', () => {
		const { leafChanged, returned, tab, insert } = setUp();
		const shown = tab();
		insert(shown);
		leafChanged(tab());
		insert(shown);
		expect(returned).not.toHaveBeenCalled();
	});

	test('answers nothing when another note gets focus', () => {
		const { leafChanged, returned, tab } = setUp();
		leafChanged(tab());
		leafChanged(null);
		expect(returned).not.toHaveBeenCalled();
	});
});
