import type { App, Component } from 'obsidian';

// Calls `returned` when the tab `el` is in gets focus (repeating items' design, "Coming back"). Reading
// view takes sections off the page while its tab is in the background or they are far from view, so
// when a tab gets focus without `el` on its page, it answers once `el` is back in that tab, unless
// another tab gets focus first.
export function onTabFocus(component: Component, app: App, el: HTMLElement, returned: () => void): void {
	let stopWaiting: (() => void) | null = null;
	const stop = () => {
		stopWaiting?.();
		stopWaiting = null;
	};
	component.register(stop);
	component.registerEvent(app.workspace.on('active-leaf-change', (leaf) => {
		stop();
		if (!leaf) return;
		const { containerEl } = leaf.view;
		if (containerEl.contains(el)) {
			returned();
			return;
		}
		stopWaiting = el.onNodeInserted(() => {
			if (!containerEl.contains(el)) return;
			stop();
			returned();
		});
	}));
}
