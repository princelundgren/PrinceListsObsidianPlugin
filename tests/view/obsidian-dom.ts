// Obsidian adds DOM helpers to every element and to the window; jsdom has none of them. These stand in
// for the ones the drawing code calls, with Obsidian's documented behavior (obsidian.d.ts).

interface ElInfo {
	cls?: string | string[];
	text?: string;
	attr?: Record<string, string | number | boolean | null>;
	type?: string;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, info: ElInfo = {}, parent?: HTMLElement): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	const classes = [info.cls ?? []].flat().flatMap((cls) => cls.split(' '));
	el.classList.add(...classes.filter(Boolean));
	if (info.text !== undefined) el.textContent = info.text;
	if (info.type !== undefined) el.setAttribute('type', info.type);
	for (const [name, value] of Object.entries(info.attr ?? {})) el.setAttr(name, value);
	parent?.appendChild(el);
	return el;
}

const element = Element.prototype as unknown as Record<string, unknown>;
Object.assign(element, {
	getAttr(this: Element, name: string) {
		return this.getAttribute(name);
	},
	setAttr(this: Element, name: string, value: string | number | boolean | null) {
		if (value === null) this.removeAttribute(name);
		else this.setAttribute(name, String(value));
	},
	hasClass(this: Element, cls: string) {
		return this.classList.contains(cls);
	},
	addClass(this: Element, ...classes: string[]) {
		this.classList.add(...classes);
	},
	removeClass(this: Element, ...classes: string[]) {
		this.classList.remove(...classes);
	},
	empty(this: HTMLElement) {
		this.replaceChildren();
	},
	hide(this: HTMLElement) {
		this.style.display = 'none';
	},
	toggle(this: HTMLElement, show: boolean) {
		this.style.display = show ? '' : 'none';
	},
	show(this: HTMLElement) {
		this.style.display = '';
	},
	isShown(this: HTMLElement) {
		return this.isConnected && this.closest('[style*="display: none"]') === null;
	},
	toggleClass(this: Element, cls: string, on: boolean) {
		this.classList.toggle(cls, on);
	},
	getText(this: Element) {
		return this.textContent ?? '';
	},
	setText(this: Element, text: string) {
		this.textContent = text;
	},
	appendText(this: Element, text: string) {
		this.appendChild(document.createTextNode(text));
	},
	setCssProps(this: HTMLElement, props: Record<string, string>) {
		for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value);
	},
	createEl(this: HTMLElement, tag: keyof HTMLElementTagNameMap, info?: ElInfo) {
		return make(tag, info, this);
	},
	createDiv(this: HTMLElement, info?: ElInfo) {
		return make('div', info, this);
	},
	createSpan(this: HTMLElement, info?: ElInfo) {
		return make('span', info, this);
	},
	onWindowMigrated() {
		return () => undefined;
	},
});
Object.assign(Node.prototype, {
	instanceOf(this: Node, type: abstract new () => Node) {
		return this instanceof type;
	},
});
Object.defineProperty(Node.prototype, 'doc', { configurable: true, get(this: Node) { return this.ownerDocument; } });
Object.defineProperty(Node.prototype, 'win', { configurable: true, get(this: Node) { return this.ownerDocument?.defaultView; } });
Object.defineProperty(Event.prototype, 'targetNode', { configurable: true, get(this: Event) { return this.target instanceof Node ? this.target : null; } });
Object.assign(globalThis, {
	createDiv: (info?: ElInfo) => make('div', info),
	createEl: (tag: keyof HTMLElementTagNameMap, info?: ElInfo) => make(tag, info),
	createSpan: (info?: ElInfo) => make('span', info),
});
