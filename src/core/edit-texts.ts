import { blockKey, blockKeys, modelBlockKeys, replaceRun, sameBlocks, UnsafeEditError } from './edit-check';
import { gapEnd, isBlankAt } from './edit-lines';
import { dominantEol, spliceLines, type Line } from './lines';
import type { ListModel, TextBlock } from './parse';
import { range, type Reordered } from './reorder';

/**
 * Writes `paragraph`'s lines as a text starting on the line after `at`, a line where a block ends:
 * with an empty line above it and one below, unless one is there already or the file ends. Lines typed
 * as another block, such as `# …`, are written as they read. Returns the lines and the text's first
 * line. Throws UnsafeEditError when the blocks around it wouldn't read as they did.
 */
export function insertText(lines: readonly Line[], model: ListModel, at: number, paragraph: readonly string[]): { lines: Line[]; start: number } {
	const eol = dominantEol(lines);
	const typed = paragraph.map((text) => ({ text, eol }));
	const added = blockKeys(typed, 0).map((block) => block.key);
	const run = [blank(eol), ...typed, ...(needsBlankBelow(lines, at) ? [blank(eol)] : [])];
	return { lines: replaceRun(lines, model, at, at, run, { added }), start: at + 1 };
}

/**
 * Takes the text out with the empty lines around it, as moveText does, with `start` the first line
 * it took out. A text emptied in its editor, with no lines left, takes only those empty lines.
 */
export function deleteText(lines: readonly Line[], model: ListModel, text: TextBlock): Reordered & { start: number } {
	return { ...rewrite(lines, model, text, null), start: textRun(lines, text).start };
}

/**
 * The text and the empty lines around it taken out, and the text written after `at` as insertText
 * writes one, in one edit. Where it was, one empty line stays only beside another text, which has one
 * above and below, or where the blocks on either side need it to read as they did. `moved[i]` is the
 * line that line `i` went to, or null for an empty line taken out. null when the text would stay
 * where it is; throws UnsafeEditError when no empty line keeps the other blocks as they were.
 */
export function moveText(lines: readonly Line[], model: ListModel, text: TextBlock, at: number): Reordered | null {
	const { start, end } = textRun(lines, text);
	return at >= start && at <= end ? null : rewrite(lines, model, text, at);
}

// moveText, or with `at` null, the text only taken out.
function rewrite(lines: readonly Line[], model: ListModel, text: TextBlock, at: number | null): Reordered {
	const { start, end } = textRun(lines, text);
	const expected = modelBlockKeys(lines, model).map((block) => block.key);
	if (at === null && text.end > text.start) expected.splice(expected.indexOf(paragraphKey(lines.slice(text.start, text.end).map((line) => line.text))), 1);
	const besideText = model.texts.some((other) => other.end === start || other.start === end);
	const eol = dominantEol(lines);
	// Each entry is a line of `lines`, or null for a new empty line.
	for (const seam of end === lines.length ? [false] : besideText ? [true] : [false, true]) {
		const order: (number | null)[] = [];
		for (let i = 0; i <= lines.length; i++) {
			if (seam && i === end) order.push(null);
			if (i === at) order.push(null, ...range(text.start, text.end), ...(needsBlankBelow(lines, at) ? [null] : []));
			if (i < lines.length && (i < start || i >= end)) order.push(i);
		}
		const result = spliceLines(lines, 0, lines.length, order.map((i) => (i === null ? blank(eol) : (lines[i] as Line))));
		if (sameBlocks(blockKeys(result, model.contentStart), expected)) return { lines: result, moved: movedLines(order, lines.length, result.length) };
	}
	throw new UnsafeEditError();
}

// The text and the empty lines on both sides of it.
function textRun(lines: readonly Line[], text: TextBlock): { start: number; end: number } {
	let start = text.start;
	while (isBlankAt(lines, start - 1)) start--;
	return { start, end: gapEnd(lines, text.end) };
}

function needsBlankBelow(lines: readonly Line[], at: number): boolean {
	return at < lines.length && !isBlankAt(lines, at);
}

// Only empty lines at the end are dropped (spliceLines), so a place at or past `count` is one of them.
function movedLines(order: readonly (number | null)[], length: number, count: number): (number | null)[] {
	const moved: (number | null)[] = Array.from({ length }, () => null);
	order.forEach((was, to) => {
		if (was !== null) moved[was] = to < count ? to : null;
	});
	return moved;
}

function paragraphKey(texts: readonly string[]): string {
	return blockKey('paragraph', texts);
}

function blank(eol: Line['eol']): Line {
	return { text: '', eol };
}
