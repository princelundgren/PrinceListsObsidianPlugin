import { Notice, setIcon } from 'obsidian';
import { headingText } from '../core/display';
import type { TagChange } from '../core/group-menu';
import { planHeadingRemoval, saveHeadingName, type HeadingSave } from '../core/heading-field';
import { headingEndTags, planHeadingTag } from '../core/heading-tags';
import { carriedTags } from '../core/inherited-tags';
import { inlineTags } from '../core/item-tags';
import { planHeadingInsert, type HeadingPlace } from '../core/list-actions';
import { tagChoices } from '../core/tag-choices';
import { contentStartLine } from '../obsidian/marker';
import { closeBlockCard } from './block-card';
import { addCollapseArrow } from './collapse';
import { fitHeight, targetOf } from './dom';
import { FIELD_CLASS } from './fields';
import { HEADING_FIELD_CLASS, NAME_REFUSED_NOTICE, type HeadingField } from './heading-field';
import type { ListBlock } from './list-block';
import { ownElement } from './own-rows';
import { buildHeading, HEADING_CLASS, LINE_ATTR } from './render-list';
import { showTagColor } from './row-marks';
import { clearSelection } from './select';
import { buildTagField } from './tag-field';
import { TagModal } from './tag-modal';
import { stripTagOrder } from './tag-suggest';
import { closeTextEditor } from './text-editor';
import { CHANGED_ELSEWHERE_NOTICE, enqueueAt, writePlanned } from './write';

const SHEET_CLASS = 'princelists-tag-sheet';
const CHIPS_CLASS = 'princelists-tag-sheet-chips';
const CHOICES_CLASS = 'princelists-tag-sheet-choices';
const CHOICE_CLASS = 'princelists-tag-sheet-choice';
const REMOVE_CLASS = 'princelists-card-tag-remove';
const tagOf = new WeakMap<HTMLElement, string>();

/** Inserts an empty heading at `place` and opens the inline heading field on it. */
export function addBlockHeading(block: ListBlock, place: HeadingPlace): void {
	clearSelection(block);
	commitBlockHeadingField(block);
	closeTextEditor(block, null);
	closeBlockCard(block);
	const anchor =
		place === 'top' || place === 'first'
			? null
			: 'afterItem' in place
				? place.afterItem
				: 'afterSection' in place
					? place.afterSection
					: 'underHeading' in place
						? place.underHeading
						: place.afterText;
	const file = block.file;
	enqueueAt(block, anchor, async (pending) => {
		if (block.viewClosed || block.file !== file) return;
		const added = await writePlanned(block, (text) => {
			const followed = followHeadingPlace(place, pending?.line ?? null);
			return followed ? planHeadingInsert(text, contentStartLine(text), followed) : null;
		});
		if (added && !block.viewClosed && block.file === file) openBlockHeadingField(block, added.line, true);
	});
}

function followHeadingPlace(place: HeadingPlace, line: number | null): HeadingPlace | null {
	if (place === 'top' || place === 'first') return place;
	if (line === null) return null;
	if ('afterItem' in place) return { afterItem: line };
	if ('afterSection' in place) return { afterSection: line };
	if ('underHeading' in place) return { underHeading: line };
	return { afterText: line };
}

/** Opens the inline heading rename field in place of the heading row on `line`. */
export function openBlockHeadingField(block: ListBlock, line: number, isNew = false): void {
	commitBlockHeadingField(block);
	closeTextEditor(block, null);
	closeBlockCard(block);
	const el = createEl('textarea', { cls: [FIELD_CLASS, HEADING_FIELD_CLASS], attr: { rows: 1, placeholder: 'Heading' } });
	const before = headingText(block.lines(), line);
	const field: HeadingField = { el, heading: block.editing.track(line), openedAt: line, before, isNew };
	el.value = before;
	block.headingField = field;
	const heading = ownElement(block.contentEl, `.${HEADING_CLASS}[${LINE_ATTR}="${line}"]`);
	if (heading) {
		block.dropBlock(heading);
		heading.replaceWith(el);
	} else {
		block.render();
	}
	fitHeight(el);
	el.focus();
	el.setSelectionRange(el.value.length, el.value.length);
}

/** Handles Enter (save) and Escape (cancel) while focus is inside the heading field. */
export function blockHeadingKeyDown(block: ListBlock, evt: KeyboardEvent): boolean {
	const field = block.headingField;
	if (!field || evt.target !== field.el) return false;
	evt.stopPropagation();
	if (evt.isComposing) return true;
	if (evt.key === 'Enter') {
		evt.preventDefault();
		commitHeading(block, field, true);
		return true;
	}
	if (evt.key === 'Escape') {
		evt.preventDefault();
		closeHeadingField(block, field, null);
		return true;
	}
	return false;
}

/** Commits and closes any open heading rename field, even if it does not currently hold focus. */
export function commitBlockHeadingField(block: ListBlock): void {
	const field = block.headingField;
	if (field) commitHeading(block, field, false);
}

export function blockHeadingBlur(block: ListBlock, target: HTMLElement): void {
	const field = block.headingField;
	if (field?.el === target) commitHeading(block, field, false);
}

function commitHeading(block: ListBlock, field: HeadingField, keepIfRefused: boolean): void {
	const name = field.el.value;
	const save = saveHeadingName(block.text, contentStartLine(block.text), field, name);
	tellSave(save);
	if (save.kind === 'refused' && keepIfRefused) return;
	closeHeadingField(block, field, save.kind === 'write' ? name : null);
}

function tellSave(save: HeadingSave): void {
	if (save.kind === 'refused') new Notice(NAME_REFUSED_NOTICE);
	else if (save.kind === 'lost') new Notice(CHANGED_ELSEWHERE_NOTICE);
}

function closeHeadingField(block: ListBlock, field: HeadingField, name: string | null): void {
	block.headingField = null;
	if (field.el.doc.activeElement === field.el) field.el.blur();
	if (name === null && !field.isNew) {
		showHeadingRow(block, field, null, false);
		block.editing.untrack(field.heading);
		return;
	}
	const file = block.file;
	enqueueAt(block, null, async () => {
		try {
			if (block.viewClosed || block.file !== file) return;
			await writeHeadingField(block, file, field, name);
		} finally {
			block.editing.untrack(field.heading);
		}
	});
}

async function writeHeadingField(
	block: ListBlock,
	file: ListBlock['file'],
	field: HeadingField,
	name: string | null,
): Promise<void> {
	if (name === null) {
		const removed = await writePlanned(block, (text) => planHeadingRemoval(text, contentStartLine(text), field));
		if (block.viewClosed || block.file !== file) return;
		if (removed) block.drawIfChanged();
		else showHeadingRow(block, field, null, false);
		return;
	}
	let save: HeadingSave = { kind: 'none' };
	const written = await writePlanned(block, (text) => {
		save = saveHeadingName(text, contentStartLine(text), field, name);
		return save.kind === 'write' ? save : null;
	});
	if (block.viewClosed || block.file !== file) return;
	if (!written) tellSave(save);
	showHeadingRow(block, field, written?.line ?? null, written !== null);
}

function showHeadingRow(block: ListBlock, field: HeadingField, line: number | null, wrote: boolean): void {
	if (wrote) {
		block.drawIfChanged();
		return;
	}
	const at = line ?? field.heading.line;
	if (!field.el.isConnected) return;
	const lines = block.lines();
	if (at === null || !block.parse().model.sections.some((section) => section.headingLine === at)) {
		block.drawIfChanged();
		return;
	}
	const headingEl = buildHeading(block, block.sourcePath, { line: at, text: headingText(lines, at) }, block.blocks);
	if (!block.compact) addCollapseArrow(headingEl, block.collapsed.lines().has(at));
	field.el.replaceWith(headingEl);
}

/** Opens Obsidian's modal tag sheet for the heading on `line`, so it is never clipped by the block's container. */
export function openBlockHeadingTags(block: ListBlock, line: number): void {
	const tracked = block.editing.track(line);
	let chipsEl: HTMLElement | null = null;
	let choicesEl: HTMLElement | null = null;
	let inputEl: HTMLInputElement | null = null;

	const currentChoices = (typed: string) => {
		const at = tracked.line;
		if (at === null) return [];
		const text = headingText(block.lines(), at);
		const leaveOut = carriedTags(inlineTags(text), block.parse().inherited.list);
		return tagChoices(stripTagOrder(block), leaveOut, typed);
	};

	const draw = () => {
		const at = tracked.line;
		if (at === null || !chipsEl || !choicesEl || !inputEl) return;
		const text = headingText(block.lines(), at);
		const tags = headingEndTags(text);
		chipsEl.empty();
		for (const tag of tags) {
			const chip = chipsEl.createSpan({ cls: ['princelists-tag', 'princelists-card-tag'], text: `#${tag}` });
			const remove = chip.createEl('button', { cls: REMOVE_CLASS, attr: { 'aria-label': `Remove #${tag}` } });
			setIcon(remove, 'x');
			tagOf.set(remove, tag);
		}
		chipsEl.toggle(tags.length > 0);
		choicesEl.empty();
		for (const { tag, isNew } of currentChoices(inputEl.value)) {
			const choice = choicesEl.createEl('button', { cls: CHOICE_CLASS });
			setIcon(choice.createSpan({ cls: 'princelists-tag-suggestion-icon' }), 'tag');
			choice.createSpan({ text: isNew ? `New tag: #${tag}` : `#${tag}` });
			tagOf.set(choice, tag);
		}
	};

	const apply = (change: TagChange, tag: string) => {
		const at = tracked.line;
		if (at === null) {
			new Notice(CHANGED_ELSEWHERE_NOTICE);
			modal.close();
			return;
		}
		const file = block.file;
		enqueueAt(block, at, async (pending) => {
			if (block.viewClosed || block.file !== file) return;
			let save: HeadingSave = { kind: 'none' };
			const written = await writePlanned(block, (text) => {
				save = pending?.line == null ? { kind: 'lost' } : planHeadingTag(text, contentStartLine(text), pending.line, change, tag);
				return save.kind === 'write' ? save : null;
			});
			if (block.viewClosed || block.file !== file) return;
			if (written) {
				block.render();
				if (block.activeModals.has(modal)) draw();
			}
			tellSave(save);
		});
	};

	const modal = new TagModal(
		block.app,
		(contentEl) => {
			const el = contentEl.createDiv({ cls: SHEET_CLASS });
			showTagColor(el, block.overdueLook.style.tagColor);
			chipsEl = el.createDiv({ cls: CHIPS_CLASS });
			const { input } = buildTagField(el);
			inputEl = input;
			choicesEl = el.createDiv({ cls: CHOICES_CLASS });
			input.addEventListener('input', draw);
			el.addEventListener('click', (evt) => {
				const target = targetOf(evt);
				if (!target) return;
				const remove = target.closest<HTMLElement>(`.${REMOVE_CLASS}`);
				const removed = remove ? tagOf.get(remove) : undefined;
				if (removed !== undefined) {
					apply('removeTag', removed);
					return;
				}
				const choice = target.closest<HTMLElement>(`.${CHOICE_CLASS}`);
				const chosen = choice ? tagOf.get(choice) : undefined;
				if (chosen !== undefined && inputEl) {
					apply('addTag', chosen);
					inputEl.value = '';
					draw();
				}
			});
			draw();
		},
		() => {
			block.activeModals.delete(modal);
			block.openModals = Math.max(0, block.openModals - 1);
			block.editing.untrack(tracked);
		},
	);
	block.activeModals.add(modal);
	modal.scope.register([], 'Enter', (evt) => {
		if (evt.isComposing || evt.target !== inputEl) return true;
		const typed = inputEl?.value ?? '';
		const first = typed.trim() === '' ? undefined : currentChoices(typed)[0];
		if (first && inputEl) {
			apply('addTag', first.tag);
			inputEl.value = '';
			draw();
		}
		return false;
	});
	block.openModals++;
	modal.open();
}
