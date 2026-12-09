import { WidgetType } from '@codemirror/view';
import { setIcon, type Component } from 'obsidian';
import type { PictureLook } from '../core/drawn-links';
import type { CardHost } from './card-host';
import { NOTES_CHECKBOX_CLASS, NOTES_DRAWN_CHECKBOX_CLASS, renderNotes } from './notes';

/** A list item's `-`, `*` or `+`, drawn as a bullet. */
export class BulletWidget extends WidgetType {
	eq(): boolean {
		return true;
	}

	toDOM(): HTMLElement {
		return createSpan({ cls: 'princelists-notes-bullet' });
	}
}

/** A checklist line's `[ ]` or `[x]`, drawn as Obsidian's box. */
export class CheckboxWidget extends WidgetType {
	constructor(readonly isTicked: boolean) {
		super();
	}

	eq(other: CheckboxWidget): boolean {
		return other.isTicked === this.isTicked;
	}

	toDOM(): HTMLElement {
		const box = createEl('input', { cls: [NOTES_CHECKBOX_CLASS, NOTES_DRAWN_CHECKBOX_CLASS], type: 'checkbox' });
		box.checked = this.isTicked;
		return box;
	}

	// The editor's own handlers tick it.
	ignoreEvent(): boolean {
		return false;
	}
}

/** A horizontal rule's Markdown, drawn as a rule across the line. */
export class RuleWidget extends WidgetType {
	eq(): boolean {
		return true;
	}

	toDOM(): HTMLElement {
		return createEl('hr', { cls: 'princelists-notes-rule-line' });
	}
}

export const NOTES_PICTURE_CLASS = 'princelists-notes-picture';
export const NOTES_PICTURE_IMG_CLASS = 'princelists-notes-picture-img';
export const NOTES_PICTURE_TOOLS_CLASS = 'princelists-notes-picture-tools';
export const NOTES_PICTURE_BTN_CLASS = 'princelists-notes-picture-btn';
export const NOTES_PICTURE_ZOOM_CLASS = 'princelists-notes-picture-zoom';
export const NOTES_PICTURE_CODE_CLASS = 'princelists-notes-picture-code';
export const NOTES_PICTURE_RESIZE_CLASS = 'princelists-notes-picture-resize';
export const NOTES_PICTURE_SELECTED_CLASS = 'is-selected';
export const NOTES_PICTURE_RESIZING_CLASS = 'is-resizing';
export const NOTES_PICTURE_SIZED_CLASS = 'has-size';
export const NOTES_PICTURE_SOURCE_CLASS = 'is-source-shown';

export interface DrawnPictureMeta {
	column: number;
	src: string;
	title: string;
}

const pictureMeta = new WeakMap<Element, DrawnPictureMeta>();

/** The column its link starts at, in its line of the notes, for a picture the editor drew from the vault. */
export function drawnPictureColumn(el: Element): number | undefined {
	return pictureMeta.get(el)?.column;
}

/** The link column, resource URL, and display title for a picture the editor drew from the vault. */
export function drawnPictureMeta(el: Element): DrawnPictureMeta | undefined {
	return pictureMeta.get(el);
}

/**
 * A picture from the vault at `src`, with the alt text and size its Markdown gives, drawn from the link
 * at `column` of its line. A change of column alone keeps the drawn picture, so it doesn't load again.
 */
export class PictureWidget extends WidgetType {
	constructor(
		readonly src: string,
		readonly look: PictureLook,
		readonly column: number,
		readonly title = '',
		readonly isSourceShown = false,
	) {
		super();
	}

	eq(other: PictureWidget): boolean {
		return (
			other.src === this.src &&
			other.look.alt === this.look.alt &&
			other.look.size === this.look.size &&
			other.column === this.column &&
			other.title === this.title &&
			other.isSourceShown === this.isSourceShown
		);
	}

	toDOM(): HTMLElement {
		const wrapper = createSpan({ cls: NOTES_PICTURE_CLASS });
		wrapper.createEl('img', { cls: NOTES_PICTURE_IMG_CLASS, attr: { draggable: 'false', decoding: 'async' } });
		const tools = wrapper.createSpan({ cls: NOTES_PICTURE_TOOLS_CLASS });
		const zoom = tools.createEl('button', {
			cls: [NOTES_PICTURE_BTN_CLASS, NOTES_PICTURE_ZOOM_CLASS],
			attr: { type: 'button', 'aria-label': 'View image', tabindex: '-1' },
		});
		setIcon(zoom, 'zoom-in');
		const code = tools.createEl('button', {
			cls: [NOTES_PICTURE_BTN_CLASS, NOTES_PICTURE_CODE_CLASS],
			attr: { type: 'button', 'aria-label': 'Edit image Markdown', tabindex: '-1' },
		});
		setIcon(code, 'code');
		wrapper.createSpan({ cls: NOTES_PICTURE_RESIZE_CLASS, attr: { 'aria-hidden': 'true' } });
		this.updateDOM(wrapper);
		return wrapper;
	}

	updateDOM(dom: HTMLElement): boolean {
		const img = dom.querySelector<HTMLImageElement>(`.${NOTES_PICTURE_IMG_CLASS}`);
		if (!img) return false;
		const [width, height] = this.look.size?.split('x') ?? [];
		const attrs = { src: this.src, alt: this.look.alt, width: width || null, height: height || null };
		for (const [name, value] of Object.entries(attrs)) {
			if (value === null) img.removeAttribute(name);
			else if (img.getAttr(name) !== value) img.setAttr(name, value);
		}
		dom.toggleClass(NOTES_PICTURE_SIZED_CLASS, this.look.size !== null);
		dom.toggleClass(NOTES_PICTURE_SOURCE_CLASS, this.isSourceShown);
		pictureMeta.set(dom, { column: this.column, src: this.src, title: this.title || this.look.alt || '' });
		return true;
	}

	// Let the editor's delegated handlers manage click, selection, lightbox, code reveal, and resize;
	// contextmenu is ignored here so the view's picture-menu listener handles it.
	ignoreEvent(event: Event): boolean {
		return event.type !== 'mousedown' && event.type !== 'click' && event.type !== 'pointerdown';
	}
}

/** A picture from the web, drawn from its Markdown by Obsidian's renderer, as in a note. */
export class WebPictureWidget extends WidgetType {
	constructor(
		readonly markdown: string,
		private readonly view: CardHost,
		private readonly sourcePath: string,
	) {
		super();
	}

	eq(other: WebPictureWidget): boolean {
		return other.markdown === this.markdown;
	}

	toDOM(): HTMLElement {
		const el = createSpan({ cls: 'princelists-notes-web-picture' });
		renderIntoWidget(this.view, this.sourcePath, el, this.markdown);
		return el;
	}

	destroy(dom: HTMLElement): void {
		unloadWidget(this.view, dom);
	}
}

// By element, since CodeMirror keeps the element of a widget that an equal one replaces.
const rendered = new WeakMap<HTMLElement, Component>();

/** Renders `markdown` into a widget's element `el` with a Component of its own, a child of `view`. */
export function renderIntoWidget(view: CardHost, sourcePath: string, el: HTMLElement, markdown: string): void {
	rendered.set(el, renderNotes(view, sourcePath, el, markdown));
}

/** Unloads what `renderIntoWidget` rendered into `el`, embeds included, for the widget's `destroy`. */
export function unloadWidget(view: CardHost, el: HTMLElement): void {
	const component = rendered.get(el);
	if (component) view.removeChild(component);
}
