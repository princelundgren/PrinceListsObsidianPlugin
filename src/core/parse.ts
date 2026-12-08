import type { Node } from 'commonmark';
import { parseMarkdown } from './markdown';
import { parseItemLine } from './item-line';
import { joinLines, type Line } from './lines';
import { childrenOf, maskLines } from './mask';

// Line numbers are 0-based indexes into the file's lines, and every end is exclusive. No range
// ends in a blank line.
export interface ItemBlock {
	titleLine: number;
	endLine: number;
	/**
	 * The indent new or rewritten notes take: that of the notes' first line that reaches the content
	 * column, where the title's `[` starts, but not 4 columns past it. With no such line, a tab when
	 * that column is 4, else that many spaces.
	 */
	notesIndent: string;
}

export interface Section {
	/** null only for sections[0], the unnamed top section, which is always there. */
	headingLine: number | null;
	items: ItemBlock[];
	/** Ends where the next section starts, so untouched content after its last item counts. */
	endLine: number;
}

/** A top-level CommonMark block, or one item of a top-level list. */
export interface Block {
	/** commonmark's node type, such as `paragraph`, `heading` or `item`. */
	type: string;
	start: number;
	end: number;
}

/** A top-level paragraph after the first heading or item, which the view draws and edits as a text. */
export interface TextBlock {
	start: number;
	end: number;
}

export interface ListModel {
	contentStart: number;
	listNote: { start: number; end: number };
	sections: Section[];
	/** In file order, and never also in `untouched`. */
	texts: TextBlock[];
	untouched: { start: number; end: number }[];
	/** The top-level blocks it was read from, so an edit's check needn't parse the same lines again. */
	blocks: Block[];
}

// The item whose title is on `titleLine`, if one is.
export function itemAt(model: ListModel, titleLine: number): ItemBlock | undefined {
	for (const section of model.sections) {
		const item = section.items.find((candidate) => candidate.titleLine === titleLine);
		if (item) return item;
	}
	return undefined;
}

/** The text that starts on `start`, if one does. */
export function textBlockAt(model: ListModel, start: number): TextBlock | undefined {
	return model.texts.find((text) => text.start === start);
}

export function topLevelBlocks(lines: readonly Line[], contentStart: number): Block[] {
	return blocksOf(lines, contentStart, topLevelParts);
}

// The document's own blocks, a whole list as one.
export function documentBlocks(lines: readonly Line[], contentStart: number): Block[] {
	return blocksOf(lines, contentStart, childrenOf);
}

function blocksOf(lines: readonly Line[], contentStart: number, partsOf: (doc: Node) => Iterable<Node>): Block[] {
	const doc = parseMarkdown(joinLines(maskLines(lines, contentStart).lines));
	return [...partsOf(doc)].map((node) => {
		const start = contentStart + node.sourcepos[0][0] - 1;
		const end = trimBlankEnd(lines, start + 1, Math.min(lines.length, contentStart + node.sourcepos[1][0]));
		return { type: node.type, start, end };
	});
}

export function parseList(lines: readonly Line[], contentStart: number): ListModel {
	const sections: Section[] = [{ headingLine: null, items: [], endLine: contentStart }];
	const untouched: ListModel['untouched'] = [];
	const texts: TextBlock[] = [];
	// Before the first heading or item, everything is part of the list note.
	let firstHeadingOrItem: number | null = null;
	let covered = contentStart;

	const blocks = topLevelBlocks(lines, contentStart);
	for (const block of blocks) {
		const { type, end } = block;
		const start = type === 'heading' ? headingContentStart(lines, block.start, end) : block.start;
		// Non-blank lines no node covers, such as link reference definitions that commonmark drops from
		// the tree, are untouched content too.
		if (firstHeadingOrItem !== null) untouched.push(...nonBlankRuns(lines, covered, start));
		const follows = start === covered || isBlank((lines[start - 1] as Line).text);
		covered = end;
		const parts = type === 'item' ? parseItemLine((lines[start] as Line).text) : null;
		if (type === 'heading') {
			sections.push({ headingLine: start, items: [], endLine: start });
		} else if (parts) {
			const notesIndent = indentForNotes(lines, start, end, columnOf(parts.before.slice(0, -1)));
			(sections[sections.length - 1] as Section).items.push({ titleLine: start, endLine: end, notesIndent });
		} else {
			if (firstHeadingOrItem === null) continue;
			if (type === 'paragraph' && follows && isText(lines, start, end)) texts.push({ start, end });
			else untouched.push({ start, end });
			continue;
		}
		firstHeadingOrItem ??= start;
	}
	if (firstHeadingOrItem !== null) untouched.push(...nonBlankRuns(lines, covered, lines.length));

	sections.forEach((section, i) => {
		const next = sections[i + 1]?.headingLine ?? lines.length;
		section.endLine = trimBlankEnd(lines, section.headingLine ?? contentStart, next);
	});
	const listNoteEnd = trimBlankEnd(lines, contentStart, firstHeadingOrItem ?? lines.length);
	return { contentStart, listNote: { start: contentStart, end: listNoteEnd }, sections, texts, untouched, blocks };
}

const TABLE_DELIMITER_ROW = /^ {0,3}\|?[ \t]*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const BLOCK_ID = /^ {0,3}\^[A-Za-z0-9-]+[ \t]*$/;
const ONE_LINE_REGION = /^(%%|\$\$)(?:(?!\1).)*\1$/;

// A paragraph is a text unless CommonMark, which has no tables, read a table as one, it is only a
// block ID, which names the block above it, or it is a comment or math that the mask left alone
// because it opens and closes on one line.
function isText(lines: readonly Line[], start: number, end: number): boolean {
	const own = lines.slice(start, end).map((line) => line.text);
	if (own.slice(1).some((text) => text.includes('|') && TABLE_DELIMITER_ROW.test(text))) return false;
	if (own.length === 1 && BLOCK_ID.test(own[0] as string)) return false;
	return !ONE_LINE_REGION.test(own.join('\n').trim());
}

// Top-level blocks, with each list split into its items.
function* topLevelParts(doc: Node): Generator<Node> {
	for (let block = doc.firstChild; block; block = block.next) {
		if (block.type !== 'list') yield block;
		else for (let item = block.firstChild; item; item = item.next) yield item;
	}
}

// A setext heading's position starts at any link reference definitions its paragraph opened with.
// Parsed alone, its content lines give a paragraph whose start commonmark moves past them.
function headingContentStart(lines: readonly Line[], start: number, end: number): number {
	// An ATX heading is one line, and one content line leaves no room for a definition.
	if (end - start < 3) return start;
	const paragraph = parseMarkdown(joinLines(lines.slice(start, end - 1))).firstChild;
	return start + (paragraph ? paragraph.sourcepos[0][0] - 1 : 0);
}

function indentForNotes(lines: readonly Line[], titleLine: number, endLine: number, contentColumn: number): string {
	// A lazy line, indented less than the content column, can't lend its indent: a line written with it
	// after an empty line would leave the item. Nor can indented code, 4 columns or
	// more past it: every note written with that indent would become code.
	for (const line of lines.slice(titleLine + 1, endLine)) {
		const indent = (/^[ \t]*/.exec(line.text) as RegExpExecArray)[0];
		const column = columnOf(indent);
		if (!isBlank(line.text) && column >= contentColumn && column < contentColumn + 4) return indent;
	}
	return contentColumn === 4 ? '\t' : ' '.repeat(contentColumn);
}

// The column after `prefix`, with a tab moving to the next multiple of 4, as in CommonMark.
export function columnOf(prefix: string): number {
	let column = 0;
	for (const char of prefix) column = char === '\t' ? column + 4 - (column % 4) : column + 1;
	return column;
}

// Removes up to `width` columns of indentation, a tab moving to the next multiple of 4. A tab that
// crosses `width` leaves its remaining columns as spaces, as CommonMark does. A lazy line is indented
// less than the content column, which `width` always reaches, so it loses all its indentation.
export function stripIndent(text: string, width: number): string {
	let column = 0;
	let i = 0;
	for (; column < width && (text[i] === ' ' || text[i] === '\t'); i++) {
		column = text[i] === '\t' ? column + 4 - (column % 4) : column + 1;
	}
	return ' '.repeat(Math.max(0, column - width)) + text.slice(i);
}

function trimBlankEnd(lines: readonly Line[], start: number, end: number): number {
	while (end > start && isBlank((lines[end - 1] as Line).text)) end--;
	return end;
}

export function nonBlankRuns(lines: readonly Line[], start: number, end: number): ListModel['untouched'] {
	const runs: ListModel['untouched'] = [];
	for (let i = start; i < end; i++) {
		if (isBlank((lines[i] as Line).text)) continue;
		const runStart = i;
		while (i < end && !isBlank((lines[i] as Line).text)) i++;
		runs.push({ start: runStart, end: i });
	}
	return runs;
}

export function isBlank(text: string): boolean {
	return /^[ \t]*$/.test(text);
}
