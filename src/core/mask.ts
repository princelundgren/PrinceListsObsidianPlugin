import type { Node } from 'commonmark';
import { parseMarkdown } from './markdown';
import { joinLines, type Line } from './lines';

// CommonMark's fence lines. A backtick fence's info string can't hold a backtick.
const COLUMN_ZERO_FENCE = /^(?:`{3,}(?!.*`)|~{3,})/;
const INDENTED_FENCE = /^ {1,3}(?:`{3,}(?!.*`)|~{3,})/;
const CLOSING_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const LEADING_FENCE_RUN = /^[ \t]*(`+|~+)/;
const OBSIDIAN_DELIMITERS = ['%%', '$$'];
// CommonMark HTML blocks of types 1 to 5 (spec 0.31.2, 4.6) end only at their end condition, so like
// a fence they can run to the end of the file. The start patterns are commonmark.js's own, which it
// tests after the line's indentation.
const HTML_BLOCK_ENDS: [start: RegExp, end: RegExp][] = [
	[/^<(?:script|pre|textarea|style)(?:\s|>|$)/i, /<\/(?:script|pre|textarea|style)>/i],
	[/^<!--/, /-->/],
	[/^<\?/, /\?>/],
	[/^<![A-Za-z]/, />/],
	[/^<!\[CDATA\[/, /\]\]>/],
];

/**
 * `runs` are the `%%` and `$$` regions, each from its opening line to its closing one, or to the
 * last line when unclosed, both inclusive.
 */
export function maskBlocks(
	lines: readonly Line[],
	contentStart: number,
): { text: string; unclosedStart: number | null; runs: [from: number, to: number][] } {
	const { lines: masked, runs } = maskLines(lines, contentStart);
	const text = joinLines(masked);
	return {
		text,
		unclosedStart: unclosedStart(parseMarkdown(text), masked, contentStart),
		runs: runs.map(([from, to]) => [contentStart + from, contentStart + to]),
	};
}

// Obsidian's %% comments and $$ math aren't CommonMark, so a checkbox line inside one would parse as
// an item. Each region that opens at column 0 becomes a fenced code block in the copy that is parsed.
// Column 0 keeps it top-level: an item's notes are indented, and a fence is never a lazy line. Fences
// and HTML blocks, whose content isn't masked, are tracked at column 0 for the same reason: an
// indented one may sit in notes, and then the end of the item closes it. A top-level fence indented
// 1 to 3 spaces is tracked too, once commonmark finds it in a masked copy.
export function maskLines(lines: readonly Line[], contentStart: number): MaskedLines {
	const content = lines.slice(contentStart);
	let trackedFenceStarts = new Set<number>();
	let masked = maskRegions(content, trackedFenceStarts);
	// Masking runs top-down, and only the lines above a fence decide whether it's top-level, so each pass
	// gets right at least the first fence the last one got wrong: one pass per line is more than enough.
	for (let pass = 0; pass < content.length; pass++) {
		const found = indentedFenceStarts(content, masked.lines);
		if (found.size === trackedFenceStarts.size && [...found].every((n) => trackedFenceStarts.has(n))) break;
		trackedFenceStarts = found;
		masked = maskRegions(content, trackedFenceStarts);
	}
	return masked;
}

interface MaskedLines {
	lines: Line[];
	runs: [from: number, to: number][];
}

function maskRegions(content: readonly Line[], trackedFenceStarts: ReadonlySet<number>): MaskedLines {
	const masked = content.slice();
	const runs: [number, number][] = [];
	let closesOpenBlock: ((text: string) => boolean) | null = null;
	for (let i = 0; i < masked.length; i++) {
		const { text } = masked[i] as Line;
		if (closesOpenBlock) {
			if (closesOpenBlock(text)) closesOpenBlock = null;
			continue;
		}
		const fence = COLUMN_ZERO_FENCE.exec(text)?.[0] ?? (trackedFenceStarts.has(i) ? fenceRun(text) : undefined);
		if (fence) {
			closesOpenBlock = (line) => closesFence(fence, line);
			continue;
		}
		const htmlEnd = HTML_BLOCK_ENDS.find(([start]) => start.test(text))?.[1];
		if (htmlEnd) {
			if (!htmlEnd.test(text)) closesOpenBlock = (line) => htmlEnd.test(line);
			continue;
		}
		const delimiter = OBSIDIAN_DELIMITERS.find((d) => text.startsWith(d) && !text.includes(d, d.length));
		if (!delimiter) continue;
		// Obsidian doesn't document where a comment or math block ends; the next line holding it ends it.
		let close = i + 1;
		while (close < masked.length && !(masked[close] as Line).text.includes(delimiter)) close++;
		// Longer than any fence inside, so nothing in the region can close it early.
		const longestInside = masked.slice(i + 1, close).reduce((n, l) => Math.max(n, fenceRun(l.text).length), 0);
		const mask = '`'.repeat(Math.max(3, longestInside + 1));
		for (const at of [i, close]) {
			const line = masked[at];
			if (line) masked[at] = { text: mask, eol: line.eol };
		}
		runs.push([i, Math.min(close, masked.length - 1)]);
		i = close;
	}
	return { lines: masked, runs };
}

// The lines that open a top-level fence indented 1 to 3 spaces in `masked`. Only a parse tells one from
// a fence in an item's notes, so it runs only when `content` has such a fence and a %% or $$ line.
function indentedFenceStarts(content: readonly Line[], masked: readonly Line[]): Set<number> {
	const starts = new Set<number>();
	const startsWithDelimiter = (text: string) => OBSIDIAN_DELIMITERS.some((d) => text.startsWith(d));
	if (!content.some((l) => INDENTED_FENCE.test(l.text)) || !content.some((l) => startsWithDelimiter(l.text))) return starts;
	for (const node of childrenOf(parseMarkdown(joinLines(masked)))) {
		const start = node.sourcepos[0][0] - 1;
		if (node.type === 'code_block' && node.info !== null && INDENTED_FENCE.test((masked[start] as Line).text)) starts.add(start);
	}
	return starts;
}

// Only the last top-level block can run to the end of the file. It never closed when its last line
// doesn't end it, which covers masked %% and $$ regions too.
function unclosedStart(doc: Node, masked: readonly Line[], contentStart: number): number | null {
	const last = doc.lastChild;
	if (!last) return null;
	const first = last.sourcepos[0][0] - 1;
	const lastLine = last.sourcepos[1][0] - 1;
	const opening = (masked[first] as Line).text;
	const closing = masked[lastLine]?.text ?? '';
	let closed = true;
	if (last.type === 'code_block' && last.info !== null) {
		closed = lastLine > first && closesFence(fenceRun(opening), closing);
	} else if (last.type === 'html_block') {
		// An HTML block's first line can also end it, as `<!-- note -->` does.
		const end = HTML_BLOCK_ENDS.find(([start]) => start.test(opening.trimStart()))?.[1];
		closed = end === undefined || end.test(closing);
	}
	return closed ? null : contentStart + first;
}

export function* childrenOf(node: Node): Generator<Node> {
	for (let child = node.firstChild; child; child = child.next) yield child;
}

// CommonMark's closing fence: the opening fence's character, at least as many, and nothing else.
function closesFence(open: string, text: string): boolean {
	const run = CLOSING_FENCE.exec(text)?.[1];
	return run !== undefined && run[0] === open[0] && run.length >= open.length;
}

function fenceRun(text: string): string {
	return LEADING_FENCE_RUN.exec(text)?.[1] ?? '';
}
