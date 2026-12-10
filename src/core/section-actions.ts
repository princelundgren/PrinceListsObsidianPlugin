import { sanitizeItemLines, withoutBlockId, withoutParagraphBlockId } from './duplicate';
import { blockKeys, modelBlockKeys, replaceRun, sameBlocks, UnsafeEditError } from './edit-check';
import { splitAtx } from './edit-headings';
import { gapEnd, isBlankAt } from './edit-lines';
import { moveEdit, type OwnEdit } from './follow';
import type { PlannedGroupEdit } from './group-actions';
import { BARE_BLOCK_ID } from './item-line';
import { dominantEol, joinLines, spliceLines, splitLines, type Line } from './lines';
import { isBlank, parseList, type ListModel, type Section, type TextBlock } from './parse';

export interface PlannedSectionInsert {
	next: string;
	edit: OwnEdit;
	headingLine: number;
}

/**
 * Extracts a section's verbatim lines (heading through its last non-blank line before the next
 * heading). Returns null when `headingLine` does not name a heading in the list.
 */
export function extractSectionLines(text: string, contentStart: number, headingLine: number): Line[] | null {
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const section = sectionAt(model, headingLine);
	if (!section) return null;
	const start = section.headingLine as number;
	const slice = trimTrailingBlankLines(lines.slice(start, section.endLine));
	return slice.length === 0 ? null : slice;
}

/**
 * Extracts a section's raw Markdown text (heading through its last non-blank line before the next
 * heading), joined with the file's dominant line ending. Returns null when `headingLine` is gone.
 */
export function extractSectionText(text: string, contentStart: number, headingLine: number): string | null {
	const lines = splitLines(text);
	const sectionLines = extractSectionLines(text, contentStart, headingLine);
	if (!sectionLines) return null;
	return sectionLines.map((line) => line.text).join(dominantEol(lines));
}

/**
 * Deletes a whole section (its heading and every item, text block, and untouched block before the
 * next heading) in one guarded write. Returns null when `headingLine` is not a heading.
 */
export function planSectionDelete(text: string, contentStart: number, headingLine: number): PlannedGroupEdit | null {
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const section = sectionAt(model, headingLine);
	if (!section) return null;
	const start = section.headingLine as number;
	const end = isBlankAt(lines, start - 1) ? gapEnd(lines, section.endLine) : section.endLine;
	const removed = modelBlockKeys(lines, model)
		.filter((block) => (block.start <= start && start < block.end) || (block.start >= start && block.end <= section.endLine))
		.map((block) => block.key);
	const edited = replaceRun(lines, model, start, end, [], { removed });
	const inserted = edited.length - (lines.length - (end - start));
	const where = lines.map((_, line) => {
		if (line < start) return line < edited.length ? line : null;
		if (line < end) return null;
		return line - (end - start) + inserted;
	});
	return { next: joinLines(edited), edit: moveEdit(where) };
}

/**
 * Duplicates a whole section right below itself: copies the heading (stripping any block id), all
 * items unticked (stripping block and Tasks ids), and any text/untouched blocks inside it.
 */
export function planSectionDuplicate(text: string, contentStart: number, headingLine: number): PlannedSectionInsert | null {
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const section = sectionAt(model, headingLine);
	if (!section) return null;
	const eol = dominantEol(lines);
	const copy = sanitizeSectionLines(lines, model, section, eol);
	if (copy.length === 0) return null;
	return insertSectionLines(lines, model, section.endLine, copy, eol, true);
}

/**
 * Appends verbatim moved `sectionLines` to the end of a destination list, normalizing line endings
 * to match the destination file. Returns null when `sectionLines` is empty.
 */
export function planAppendSection(text: string, contentStart: number, sectionLines: readonly Line[]): PlannedSectionInsert | null {
	if (sectionLines.length === 0) return null;
	const lines = splitLines(text);
	const model = parseList(lines, contentStart);
	const eol = dominantEol(lines);
	const normalized = sectionLines.map((line) => ({ text: line.text, eol }));
	let at = lines.length;
	while (at > contentStart && isBlank((lines[at - 1] as Line).text)) at--;
	const preferLeadingBlank = at > contentStart;
	return insertSectionLines(lines, model, at, normalized, eol, preferLeadingBlank);
}

function sectionAt(model: ListModel, headingLine: number): Section | undefined {
	return model.sections.find((section) => section.headingLine === headingLine);
}

function sanitizeSectionLines(lines: readonly Line[], model: ListModel, section: Section, eol: '\n' | '\r\n'): Line[] {
	const start = section.headingLine as number;
	const headingBlock = model.blocks.find((block) => block.type === 'heading' && block.start <= start && start < block.end);
	const headingEnd = headingBlock ? headingBlock.end : start + 1;
	const itemsByStart = new Map(section.items.map((item) => [item.titleLine, item]));
	const textsByStart = new Map(
		model.texts.filter((block) => block.start >= start && block.end <= section.endLine).map((block) => [block.start, block]),
	);

	const out: Line[] = [];
	out.push(...sanitizeHeadingLines(lines.slice(start, headingEnd), eol));
	let at = headingEnd;
	while (at < section.endLine) {
		const item = itemsByStart.get(at);
		if (item) {
			out.push(...sanitizeItemLines(lines, item, eol, true));
			at = item.endLine;
			continue;
		}
		const textBlock = textsByStart.get(at);
		if (textBlock) {
			out.push(...sanitizeTextBlockLines(lines, textBlock, eol));
			at = textBlock.end;
			continue;
		}
		const line = lines[at] as Line;
		out.push({ text: line.text, eol: line.eol || eol });
		at++;
	}
	return trimTrailingBlankLines(out).map((line) => ({ text: line.text, eol }));
}

function sanitizeHeadingLines(headingLines: readonly Line[], eol: '\n' | '\r\n'): Line[] {
	if (headingLines.length === 0) return [];
	const first = headingLines[0] as Line;
	if (headingLines.length === 1 && splitAtx(first.text)) {
		return [{ text: withoutBlockId(first.text), eol }];
	}
	const copy = headingLines.map((line) => ({ text: line.text, eol }));
	if (copy.length >= 2) {
		const textIdx = copy.length - 2;
		const textLine = copy[textIdx] as Line;
		copy[textIdx] = { text: withoutParagraphBlockId(textLine.text), eol };
	} else {
		copy[0] = { text: withoutBlockId(first.text), eol };
	}
	return copy;
}

function sanitizeTextBlockLines(lines: readonly Line[], block: TextBlock, eol: '\n' | '\r\n'): Line[] {
	const copy = lines.slice(block.start, block.end).map((line) => line.text);
	const last = copy.length - 1;
	if (last > 0 && BARE_BLOCK_ID.test((copy[last] as string).trim())) copy.pop();
	else if (last >= 0) copy[last] = withoutParagraphBlockId(copy[last] as string);
	return copy.map((text) => ({ text, eol }));
}

function insertSectionLines(
	lines: readonly Line[],
	model: ListModel,
	at: number,
	sectionLines: readonly Line[],
	eol: '\n' | '\r\n',
	preferLeadingBlank: boolean,
): PlannedSectionInsert {
	const expected = [
		...modelBlockKeys(lines, model).map((block) => block.key),
		...blockKeys(sectionLines, 0).map((block) => block.key),
	];
	const blank: Line = { text: '', eol };
	const paddings: [Line[], Line[]][] = preferLeadingBlank
		? [
				[[blank], []],
				[[], []],
				[[blank], [blank]],
				[[], [blank]],
			]
		: [
				[[], []],
				[[], [blank]],
				[[blank], []],
				[[blank], [blank]],
			];
	for (const [lead, trail] of paddings) {
		const edited = spliceLines(lines, at, 0, [...lead, ...sectionLines, ...trail]);
		if (sameBlocks(blockKeys(edited, model.contentStart), expected)) {
			const added = edited.length - lines.length;
			return {
				next: joinLines(edited),
				edit: moveEdit(lines.map((_, line) => (line < at ? line : line + added))),
				headingLine: at + lead.length,
			};
		}
	}
	throw new UnsafeEditError();
}

function trimTrailingBlankLines(lines: readonly Line[]): Line[] {
	let end = lines.length;
	while (end > 1 && isBlank((lines[end - 1] as Line).text)) end--;
	return lines.slice(0, end);
}
