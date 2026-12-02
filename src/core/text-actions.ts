import { deleteText, insertText, moveText } from './edit-texts';
import { moveEdit, ownEdit } from './follow';
import { joinLines, splitLines } from './lines';
import { deletePlan, type PlannedDelete, type PlannedInsert, type PlannedMove } from './list-actions';
import { itemAt, parseList, textBlockAt, type ListModel, type Section } from './parse';

/**
 * Where a text goes: after the item whose title is on a line, with its notes; after the text that
 * starts on a line; or directly under the heading on a line, above anything under it.
 */
export type TextPlace = { afterItem: number } | { afterText: number } | { underHeading: number };

/**
 * A new text's first save: `paragraph`'s lines as a text at `place`, `line` its first line. null when
 * nothing is on the place's line any more; throws UnsafeEditError as insertText does.
 */
export function planTextInsert(text: string, contentStart: number, place: TextPlace, paragraph: readonly string[]): PlannedInsert | null {
	const { lines, model } = parse(text, contentStart);
	const at = textPlaceLine(model, place);
	if (at === null) return null;
	const result = insertText(lines, model, at, paragraph);
	const next = joinLines(result.lines);
	return { next, line: result.start, edit: ownEdit(at, text, next, 'insert'), inserted: { textBefore: text, textAfter: next } };
}

/**
 * Delete text, with its Undo. Its edit maps every line, since the lines it takes out start above the
 * text, at the empty line there. null when no text starts on `start`.
 */
export function planTextDelete(text: string, contentStart: number, start: number): PlannedDelete | null {
	const { lines, model } = parse(text, contentStart);
	const block = textBlockAt(model, start);
	if (!block) return null;
	const result = deleteText(lines, model, block);
	return { ...deletePlan(text, result.lines, result.start), edit: moveEdit(result.moved) };
}

/**
 * A dropped text. null when the text or the place is gone, or the text would stay where it is; throws
 * UnsafeEditError as moveText does.
 */
export function planTextMove(text: string, contentStart: number, start: number, place: TextPlace): PlannedMove | null {
	const { lines, model } = parse(text, contentStart);
	const block = textBlockAt(model, start);
	const at = textPlaceLine(model, place);
	if (!block || at === null) return null;
	const moved = moveText(lines, model, block, at);
	const next = moved && joinLines(moved.lines);
	return moved && next !== text ? { next: next as string, edit: moveEdit(moved.moved) } : null;
}

/**
 * The line a text at the place goes before: where the item, the text or the heading's block ends. null
 * when the place's line holds no such row.
 */
export function textPlaceLine(model: ListModel, place: TextPlace): number | null {
	if ('afterItem' in place) return itemAt(model, place.afterItem)?.endLine ?? null;
	if ('afterText' in place) return textBlockAt(model, place.afterText)?.end ?? null;
	const line = place.underHeading;
	if (!model.sections.some((section) => section.headingLine === line)) return null;
	// A setext heading's block can start above its text, at a link definition it opens with.
	return model.blocks.find((block) => block.type === 'heading' && block.start <= line && line < block.end)?.end ?? null;
}

/**
 * Where the list's New text adds in `section`: after its last row, an item or a text, or under its
 * heading when it has none. null for the part before the first heading while it has no items, where a
 * paragraph is the list note, not a text.
 */
export function textEndOfSection(model: ListModel, section: Section): TextPlace | null {
	const item = section.items[section.items.length - 1];
	const top = section.headingLine ?? model.contentStart;
	const text = model.texts.filter((block) => block.start > top && block.start < section.endLine).pop();
	if (text && (!item || text.start > item.titleLine)) return { afterText: text.start };
	if (item) return { afterItem: item.titleLine };
	return section.headingLine === null ? null : { underHeading: section.headingLine };
}

/** The line of the row the place is after or under. */
export function placeAnchor(place: TextPlace): number {
	return 'afterItem' in place ? place.afterItem : 'afterText' in place ? place.afterText : place.underHeading;
}

/** The same kind of place, at the row on `line`. */
export function placeOn(place: TextPlace, line: number): TextPlace {
	return 'afterItem' in place ? { afterItem: line } : 'afterText' in place ? { afterText: line } : { underHeading: line };
}

function parse(text: string, contentStart: number) {
	const lines = splitLines(text);
	return { lines, model: parseList(lines, contentStart) };
}
