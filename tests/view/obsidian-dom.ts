// What Obsidian adds to the DOM and these modules use; jsdom has none of it.
interface ElementOptions {
	cls?: string | string[];
	text?: string;
	type?: string;
	attr?: Record<string, string | number>;
}
function createEl(this: HTMLElement, tag: string, options: ElementOptions = {}): HTMLElement {
	const el = this.ownerDocument.createElement(tag);
	if (options.cls) el.classList.add(...[options.cls].flat().flatMap((cls) => cls.split(' ')));
	if (options.text) el.textContent = options.text;
	if (options.type) el.setAttribute('type', options.type);
	for (const [name, value] of Object.entries(options.attr ?? {})) el.setAttribute(name, String(value));
	this.appendChild(el);
	return el;
}
Object.assign(HTMLElement.prototype, {
	createEl,
	createDiv(this: HTMLElement, options?: ElementOptions) {
		return createEl.call(this, 'div', options);
	},
	createSpan(this: HTMLElement, options?: ElementOptions) {
		return createEl.call(this, 'span', options);
	},
	setAttr(this: HTMLElement, name: string, value: string) {
		this.setAttribute(name, value);
	},
	setText(this: HTMLElement, text: string) {
		this.textContent = text;
	},
	addClass(this: HTMLElement, cls: string) {
		this.classList.add(cls);
	},
	toggleClass(this: HTMLElement, cls: string, value: boolean) {
		this.classList.toggle(cls, value);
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
	isShown(this: HTMLElement) {
		return this.isConnected && this.closest('[style*="display: none"]') === null;
	},
});
Object.defineProperty(Node.prototype, 'doc', { configurable: true, get(this: Node) { return this.ownerDocument; } });
Object.defineProperty(Node.prototype, 'win', { configurable: true, get(this: Node) { return this.ownerDocument?.defaultView; } });
Object.assign(Node.prototype, {
	instanceOf(this: Node, type: new () => unknown) {
		return this instanceof type;
	},
});
Object.defineProperty(Event.prototype, 'targetNode', { configurable: true, get(this: Event) { return this.target; } });
