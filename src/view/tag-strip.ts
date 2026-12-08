import { setIcon, setTooltip } from 'obsidian';
import { isAnyLit, NO_LIT_TAGS, sameTag, toggleTag, type LitTags } from '../core/tags';
import { addHiddenLabel } from './dom';
import type { FilterHost } from './filter';

export const TAG_STRIP_CLASS = 'princelists-tag-strip';
export const STRIP_TAG_CLASS = 'princelists-strip-tag';
export const NO_TAG_CLASS = 'princelists-strip-no-tag';
export const CLEAR_TAGS_CLASS = 'princelists-clear-tags';
export const STRIP_TOGGLE_CLASS = 'princelists-strip-toggle';
const TAG_HIDDEN_CLASS = 'princelists-tag-hidden';
const COLLAPSED_ROWS = 2;
const ROW_TOLERANCE_PX = 2;

const tagOfButton = new WeakMap<HTMLElement, string>();
const canonicalTags = new WeakMap<HTMLElement, HTMLElement[]>();
const reorderedStrips = new WeakSet<HTMLElement>();
const stripWatchers = new WeakMap<FilterHost, { strip: HTMLElement; observer: ResizeObserver; width: number }>();
const cleanupRegistered = new WeakSet<FilterHost>();

/** Whether `view` shows its tag strip: always, or only while its filter field is open, as the setting says. */
export function showsTagStrip(view: FilterHost): boolean {
	return view.tagStripMode() === 'always' || view.filter !== null;
}

/**
 * Draws `view` again after the "Tag strip" setting changes. A strip that no longer shows takes its lit
 * tags with it, as closing the field does with "While filtering", so no hidden tag filters the rows.
 */
export function followTagStripMode(view: FilterHost): void {
	if (!showsTagStrip(view)) {
		view.litTags = NO_LIT_TAGS;
		view.tagStripExpanded = false;
	}
	view.render();
}

/**
 * Adds the strip of `tags` to `parent`, or nothing for no tags: No tag, then a toggle button per tag,
 * each pressed while `lit` holds it, then "Clear tags" while anything is lit. The view's delegated
 * click listener hands a press on one to `stripClick`. Call `clampTagStripInView` once the strip is
 * in the page so long strips cap at two rows.
 */
export function buildTagStrip(parent: HTMLElement, tags: readonly string[], lit: LitTags): void {
	if (tags.length === 0) return;
	const strip = parent.createDiv({ cls: TAG_STRIP_CLASS, attr: { role: 'group' } });
	addHiddenLabel(strip, 'Tags');
	addToggle(strip, NO_TAG_CLASS, 'No tag', lit.untagged);
	const buttons: HTMLElement[] = [];
	for (const tag of tags) {
		const button = addToggle(strip, STRIP_TAG_CLASS, `#${tag}`, lit.tags.some((litTag) => sameTag(litTag, tag)));
		tagOfButton.set(button, tag);
		buttons.push(button);
	}
	canonicalTags.set(strip, buttons);
	if (!isAnyLit(lit)) return;
	const clear = strip.createEl('button', { cls: CLEAR_TAGS_CLASS });
	setIcon(clear, 'x');
	setTooltip(clear, 'Clear tags');
}

/** Clamps the tag strip inside `view`, if one is drawn, to two rows while collapsed, and watches its width. */
export function clampTagStripInView(view: FilterHost): void {
	const strip = view.contentEl.querySelector<HTMLElement>(`.${TAG_STRIP_CLASS}`);
	if (!strip) {
		stopWatchingStrip(view);
		return;
	}
	clampTagStrip(strip, view.tagStripExpanded);
	watchStripWidth(view, strip);
}

function watchStripWidth(view: FilterHost, strip: HTMLElement): void {
	const existing = stripWatchers.get(view);
	if (existing?.strip === strip) {
		existing.width = strip.clientWidth;
		return;
	}
	stopWatchingStrip(view);
	const win = strip.win as (Window & { ResizeObserver?: typeof ResizeObserver }) | undefined;
	if (!win?.ResizeObserver) return;
	const state = { strip, width: strip.clientWidth, observer: null as unknown as ResizeObserver };
	state.observer = new win.ResizeObserver(() => {
		const width = strip.clientWidth;
		if (width === state.width) return;
		state.width = width;
		clampTagStrip(strip, view.tagStripExpanded);
	});
	state.observer.observe(strip);
	stripWatchers.set(view, state);
	if (!cleanupRegistered.has(view)) {
		cleanupRegistered.add(view);
		view.register?.(() => {
			stopWatchingStrip(view);
			cleanupRegistered.delete(view);
		});
	}
}

function stopWatchingStrip(view: FilterHost): void {
	stripWatchers.get(view)?.observer.disconnect();
	stripWatchers.delete(view);
}

/**
 * Caps a live tag strip at two rows when collapsed, promoting any overflowing lit tags so active
 * filters stay visible, and adding a "+N more" or "Show less" toggle when tags exceed two rows.
 */
export function clampTagStrip(strip: HTMLElement, expanded: boolean): void {
	strip.querySelector(`.${STRIP_TOGGLE_CLASS}`)?.remove();
	restoreOrder(strip);
	const tagButtons = Array.from(strip.querySelectorAll<HTMLElement>(`.${STRIP_TAG_CLASS}`));
	for (const button of tagButtons) button.removeClass(TAG_HIDDEN_CLASS);
	let tops = rowMidpoints(visibleButtons(strip));
	if (tops.length <= COLLAPSED_ROWS) return;
	const clear = strip.querySelector<HTMLElement>(`.${CLEAR_TAGS_CLASS}`);
	if (expanded) {
		insertToggle(strip, clear, 'Show less', true);
		return;
	}
	const firstCutoff = tops[COLLAPSED_ROWS - 1];
	if (firstCutoff === undefined) return;
	let maxMid = firstCutoff + ROW_TOLERANCE_PX;
	const hasUnlit = tagButtons.some((button) => !button.hasClass('is-lit'));
	const overflowingLit = hasUnlit
		? tagButtons.filter((button) => button.hasClass('is-lit') && midpointOf(button) > maxMid)
		: [];
	if (overflowingLit.length > 0) {
		promoteAfterNoTag(strip, overflowingLit);
		tops = rowMidpoints(visibleButtons(strip));
		const nextCutoff = tops[COLLAPSED_ROWS - 1];
		if (tops.length <= COLLAPSED_ROWS || nextCutoff === undefined) {
			restoreOrder(strip);
		} else {
			maxMid = nextCutoff + ROW_TOLERANCE_PX;
		}
	}
	const unlit = Array.from(strip.querySelectorAll<HTMLElement>(`.${STRIP_TAG_CLASS}:not(.is-lit)`));
	const overflowIndex = unlit.findIndex((button) => midpointOf(button) > maxMid);
	const visibleUnlit = overflowIndex === -1 ? [...unlit] : unlit.slice(0, overflowIndex);
	let hiddenCount = 0;
	if (overflowIndex !== -1) {
		for (const button of unlit.slice(overflowIndex)) {
			button.addClass(TAG_HIDDEN_CLASS);
			hiddenCount++;
		}
	}
	const toggle = insertToggle(strip, clear, `+${hiddenCount} more`, false);
	while (visibleUnlit.length > 0 && rowMidpoints(visibleButtons(strip)).length > COLLAPSED_ROWS) {
		const last = visibleUnlit.pop();
		if (!last) break;
		last.addClass(TAG_HIDDEN_CLASS);
		hiddenCount++;
		toggle.textContent = `+${hiddenCount} more`;
	}
	if (hiddenCount === 0) {
		toggle.remove();
		restoreOrder(strip);
	}
}

function restoreOrder(strip: HTMLElement): void {
	if (!reorderedStrips.has(strip)) return;
	const buttons = canonicalTags.get(strip);
	const clear = strip.querySelector<HTMLElement>(`.${CLEAR_TAGS_CLASS}`);
	if (buttons) {
		for (const button of buttons) strip.insertBefore(button, clear);
	}
	reorderedStrips.delete(strip);
}

function promoteAfterNoTag(strip: HTMLElement, buttons: readonly HTMLElement[]): void {
	const noTag = strip.querySelector<HTMLElement>(`.${NO_TAG_CLASS}`);
	let anchor: Node | null = noTag ? noTag.nextSibling : strip.firstChild;
	for (const button of buttons) {
		strip.insertBefore(button, anchor);
		anchor = button.nextSibling;
	}
	reorderedStrips.add(strip);
}

function insertToggle(strip: HTMLElement, before: HTMLElement | null, text: string, expanded: boolean): HTMLElement {
	const toggle = strip.createEl('button', {
		cls: STRIP_TOGGLE_CLASS,
		text,
		attr: { 'aria-expanded': String(expanded) },
	});
	if (before) strip.insertBefore(toggle, before);
	return toggle;
}

function visibleButtons(strip: HTMLElement): HTMLElement[] {
	return Array.from(strip.querySelectorAll<HTMLElement>('button')).filter((button) => !button.hasClass(TAG_HIDDEN_CLASS));
}

function midpointOf(button: HTMLElement): number {
	return button.offsetTop + button.offsetHeight / 2;
}

function rowMidpoints(buttons: readonly HTMLElement[]): number[] {
	const mids: number[] = [];
	for (const button of buttons) {
		const mid = midpointOf(button);
		if (mids.every((existing) => Math.abs(existing - mid) > ROW_TOLERANCE_PX)) mids.push(mid);
	}
	return mids.sort((a, b) => a - b);
}

function addToggle(strip: HTMLElement, cls: string, text: string, isLit: boolean): HTMLElement {
	const button = strip.createEl('button', { cls, text, attr: { 'aria-pressed': String(isLit) } });
	button.toggleClass('is-lit', isLit);
	return button;
}

/** A press in the strip: on No tag, on a tag, on "Clear tags", or on "+N more" / "Show less". */
type StripPress = { kind: 'untagged' } | { kind: 'tag'; tag: string } | { kind: 'clear' } | { kind: 'toggle' };

function pressOn(target: HTMLElement): { button: HTMLElement; press: StripPress } | null {
	const button = target.closest<HTMLElement>(`.${NO_TAG_CLASS}, .${STRIP_TAG_CLASS}, .${CLEAR_TAGS_CLASS}, .${STRIP_TOGGLE_CLASS}`);
	if (!button) return null;
	if (button.hasClass(NO_TAG_CLASS)) return { button, press: { kind: 'untagged' } };
	if (button.hasClass(CLEAR_TAGS_CLASS)) return { button, press: { kind: 'clear' } };
	if (button.hasClass(STRIP_TOGGLE_CLASS)) return { button, press: { kind: 'toggle' } };
	const tag = tagOfButton.get(button);
	return tag === undefined ? null : { button, press: { kind: 'tag', tag } };
}

function litAfter(lit: LitTags, press: Exclude<StripPress, { kind: 'toggle' }>): LitTags {
	switch (press.kind) {
		case 'untagged':
			return { ...lit, untagged: !lit.untagged };
		case 'tag':
			return { ...lit, tags: toggleTag(lit.tags, press.tag) };
		case 'clear':
			return NO_LIT_TAGS;
	}
}

/**
 * Lights or puts out No tag or the strip tag `target` is on, clears everything for "Clear tags", or
 * expands/collapses the strip, then draws `view` again. Returns whether `target` was on one of the
 * strip's buttons.
 */
export function stripClick(view: FilterHost, target: HTMLElement): boolean {
	const pressed = pressOn(target);
	if (!pressed) return false;
	const strip = pressed.button.closest(`.${TAG_STRIP_CLASS}`);
	const hadFocus = strip?.contains(pressed.button.doc.activeElement) ?? false;
	if (pressed.press.kind === 'toggle') {
		view.tagStripExpanded = !view.tagStripExpanded;
	} else {
		view.litTags = litAfter(view.litTags, pressed.press);
	}
	view.render();
	if (hadFocus) focusStrip(view, pressed.press);
	return true;
}

// The pressed button was drawn again, so focus would fall to the page and the view's own keys would
// stop working: it goes to the same button, else the strip's first, else the view.
function focusStrip(view: FilterHost, press: StripPress): void {
	if (press.kind === 'toggle') {
		const toggle = view.contentEl.querySelector<HTMLElement>(`.${STRIP_TOGGLE_CLASS}`);
		if (toggle) {
			toggle.focus();
			return;
		}
	}
	const buttons = Array.from(view.contentEl.querySelectorAll<HTMLElement>(`.${NO_TAG_CLASS}, .${STRIP_TAG_CLASS}`))
		.filter((button) => !button.hasClass(TAG_HIDDEN_CLASS));
	const same = buttons.find((button) => {
		if (press.kind === 'untagged') return button.hasClass(NO_TAG_CLASS);
		return press.kind === 'tag' && sameTag(tagOfButton.get(button) ?? '', press.tag);
	});
	const next = same ?? buttons[0];
	if (next) next.focus();
	else view.app.workspace.setActiveLeaf(view.leaf, { focus: true });
}
