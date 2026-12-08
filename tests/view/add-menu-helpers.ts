import { splitLines } from '../../src/core/lines';
import { parseList } from '../../src/core/parse';

export interface MockView {
	containerEl: HTMLElement;
	contentEl: HTMLElement;
	listScrollEl: HTMLElement;
	text: string;
	selected: number | null;
	selecting: boolean;
	card: unknown;
	addsPending: number;
	swallowNextClick: boolean;
	newItemButton: HTMLButtonElement | null;
	addMenu: unknown;
	onNewList?: () => void;
	settings: () => { floatingAddButton: 'everywhere' };
	parse: () => { model: ReturnType<typeof parseList> };
	enqueue: (fn: () => Promise<void>) => Promise<void>;
	register: (cb: () => void) => void;
	registerDomEvent: (el: EventTarget, type: string, cb: EventListenerOrEventListenerObject, opts?: AddEventListenerOptions) => void;
}

export function makeMockView(
	buildNewItemButton: (view: never, label: string, edgeScroll: null) => HTMLButtonElement,
	markdown: string,
	selected: number | null,
	onNewList?: () => void,
): { view: MockView; button: HTMLButtonElement; cleanup: () => void } {
	const cleanups: (() => void)[] = [];
	const containerEl = document.body.createDiv();
	const contentEl = containerEl.createDiv();
	const listScrollEl = contentEl.createDiv();
	const view: MockView = {
		containerEl,
		contentEl,
		listScrollEl,
		text: markdown,
		selected,
		selecting: false,
		card: null,
		addsPending: 0,
		swallowNextClick: false,
		newItemButton: null,
		addMenu: null,
		onNewList,
		settings: () => ({ floatingAddButton: 'everywhere' }),
		parse: () => ({ model: parseList(splitLines(view.text), 0) }),
		enqueue: async (fn) => {
			await fn();
		},
		register: (cb) => cleanups.push(cb),
		registerDomEvent: (el, type, cb, opts) => {
			el.addEventListener(type, cb, opts);
			cleanups.push(() => el.removeEventListener(type, cb, opts));
		},
	};
	const button = buildNewItemButton(view as never, 'New item', null);
	view.newItemButton = button;
	return {
		view,
		button,
		cleanup: () => {
			for (const fn of cleanups) fn();
			containerEl.remove();
		},
	};
}

export function pointerEvent(type: string, props: Partial<PointerEventInit> & { pointerType?: string }): Event {
	const evt = new MouseEvent(type, {
		bubbles: true,
		cancelable: true,
		button: props.button ?? 0,
		clientX: props.clientX ?? 0,
		clientY: props.clientY ?? 0,
	});
	Object.defineProperty(evt, 'pointerType', { value: props.pointerType ?? 'mouse' });
	Object.defineProperty(evt, 'pointerId', { value: props.pointerId ?? 1 });
	Object.defineProperty(evt, 'isPrimary', { value: props.isPrimary ?? true });
	return evt;
}

export function itemLabels(containerEl: HTMLElement): string[] {
	return Array.from(containerEl.querySelectorAll('.princelists-add-menu-item')).map((el) => el.textContent ?? '');
}

export function makeDragEvents(): { dragData: Map<string, string>; dragEvent: (type: string, clientY?: number) => Event } {
	const dragData = new Map<string, string>();
	const dataTransfer = {
		get types() {
			return Array.from(dragData.keys());
		},
		effectAllowed: '',
		dropEffect: '',
		setData: (k: string, v: string) => dragData.set(k, v),
	};
	const dragEvent = (type: string, clientY = 30) => {
		const evt = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
		Object.defineProperty(evt, 'dataTransfer', { value: dataTransfer });
		return evt;
	};
	return { dragData, dragEvent };
}
