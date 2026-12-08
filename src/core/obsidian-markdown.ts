import { Autolink, GFM, Strikethrough, parser, type BlockContext, type BlockParser, type DelimiterType, type InlineContext, type InlineParser, type Line, type MarkdownConfig } from '@lezer/markdown';
import { tagBodyAt } from './tags';

const EQUALS = 61;
const DOLLAR = 36;
const BANG = 33;
const BRACKET = 91;
const PERCENT = 37;
const HASH = 35;
const HIGHLIGHT_DELIMITER: DelimiterType = { resolve: 'Highlight', mark: 'HighlightMark' };

const isSpace = (char: string) => /\s|^$/.test(char);

const highlight: InlineParser = {
	name: 'Highlight',
	parse(cx, next, pos) {
		if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS) return -1;
		return cx.addDelimiter(HIGHLIGHT_DELIMITER, pos, pos + 2, !isSpace(cx.slice(pos + 2, pos + 3)), !isSpace(cx.slice(pos - 1, pos)));
	},
	after: 'Emphasis',
};

// A wikilink or embed, taken whole so nothing in its target or alias reads as Markdown.
const wikiLink: InlineParser = {
	name: 'WikiLink',
	parse(cx, next, pos) {
		const open = next === BANG ? pos + 1 : pos;
		if (cx.char(open) !== BRACKET || cx.char(open + 1) !== BRACKET) return -1;
		return addOpaque(cx, 'WikiLink', pos, cx.slice(open, cx.end).indexOf(']]', 2), open, 2);
	},
	before: 'Link',
};

// A #tag as `tagBodyAt` reads it, taken whole so its underscores don't read as italic. As in
// Obsidian, a tag follows a space, the start of the text or a mark that may open a span.
const tag: InlineParser = {
	name: 'Tag',
	parse(cx, next, pos) {
		if (next !== HASH || !(pos === cx.offset || /[\s*_~=]/.test(cx.slice(pos - 1, pos)))) return -1;
		const body = tagBodyAt(cx.slice(pos + 1, cx.end));
		if (!body) return -1;
		return cx.addElement(cx.elt('Tag', pos, pos + 1 + body.length));
	},
	before: 'Emphasis',
};

// $math$ as Obsidian reads it: no space just inside either `$`, and an escaped `\$` inside doesn't close it.
const inlineMath: InlineParser = {
	name: 'InlineMath',
	parse(cx, next, pos) {
		if (next !== DOLLAR) return -1;
		if (cx.char(pos + 1) === DOLLAR) return addOpaque(cx, 'InlineMath', pos, cx.slice(pos, cx.end).indexOf('$$', 2), pos, 2);
		if (isSpace(cx.slice(pos + 1, pos + 2))) return -1;
		const rest = cx.slice(pos, cx.end);
		let close = rest.indexOf('$', 2);
		while (close > 0 && (isSpace(rest.charAt(close - 1)) || rest.charAt(close - 1) === '\\')) close = rest.indexOf('$', close + 1);
		return addOpaque(cx, 'InlineMath', pos, close, pos, 1);
	},
	before: 'Emphasis',
};

const inlineComment: InlineParser = {
	name: 'InlineComment',
	parse(cx, next, pos) {
		if (next !== PERCENT || cx.char(pos + 1) !== PERCENT) return -1;
		return addOpaque(cx, 'InlineComment', pos, cx.slice(pos, cx.end).indexOf('%%', 2), pos, 2);
	},
	before: 'Emphasis',
};

// An element from `from` to the closing delimiter found `close` characters after `base`, if found.
function addOpaque(cx: InlineContext, name: string, from: number, close: number, base: number, closeLength: number): number {
	return close < 0 ? -1 : cx.addElement(cx.elt(name, from, base + close + closeLength));
}

/**
 * A $$ math block or %% comment block, taken whole, as Obsidian reads them: a line whose text starts
 * with the delimiter opens one, unless it closes it too, and the next line holding it closes it. Blank
 * lines don't end it, but the end of the list item or quote it opened in does, except for a line right
 * after one of its own, which it takes in as a paragraph takes a lazy line. Unlike Obsidian, it takes in
 * a new list item that way too, so that line keeps its marks.
 */
function delimitedBlock(name: string, delimiter: string): BlockParser {
	const opens = (line: Line) => line.text.startsWith(delimiter, line.pos);
	return {
		name,
		parse(cx, line) {
			if (!opens(line)) return false;
			const from = cx.lineStart + line.pos;
			const inContainers = staysInContainers(cx, line);
			let to = cx.lineStart + line.text.length;
			let closed = line.text.includes(delimiter, line.pos + delimiter.length);
			let afterText = true;
			while (!closed && cx.nextLine()) {
				const isBlank = line.pos === line.text.length;
				if (!inContainers(line) && (isBlank || !afterText)) break;
				afterText = !isBlank;
				to = cx.lineStart + line.text.length;
				closed = line.text.includes(delimiter, line.pos);
			}
			if (closed) cx.nextLine();
			cx.addElement(cx.elt(name, from, to));
			return true;
		},
		endLeaf: (_cx, line) => opens(line),
		before: 'FencedCode',
	};
}

/**
 * Whether a later line is still inside every list item and quote around `opening`. Each matched quote
 * leaves a marker, and each list item or quote adds to the base indent: a quote one column or two, as
 * a space follows its `>` or not, so the indent is allowed one column less per quote.
 */
function staysInContainers(cx: BlockContext, opening: Line): (line: Line) => boolean {
	let quotes = 0;
	for (let depth = 0; depth < cx.depth; depth++) if (cx.parentType(depth).name === 'Blockquote') quotes++;
	const indent = opening.baseIndent - quotes;
	return (line) => line.markers.length >= quotes && line.baseIndent >= indent;
}

const OBSIDIAN_INLINE: MarkdownConfig = {
	defineNodes: ['Highlight', 'HighlightMark', 'WikiLink', 'Tag', 'InlineMath', 'InlineComment'],
	parseInline: [highlight, wikiLink, tag, inlineMath, inlineComment],
};

const OBSIDIAN_BLOCKS: MarkdownConfig = {
	defineNodes: ['MathBlock', 'CommentBlock'],
	parseBlock: [delimitedBlock('MathBlock', '$$'), delimitedBlock('CommentBlock', '%%')],
};

/** CommonMark and GFM, as @lezer/markdown reads them, with the inline and block syntax Obsidian adds. */
export const obsidianMarkdown = parser.configure([GFM, OBSIDIAN_INLINE, OBSIDIAN_BLOCKS]);

const BLOCK_PARSERS = [
	'LinkReference',
	'IndentedCode',
	'FencedCode',
	'Blockquote',
	'HorizontalRule',
	'BulletList',
	'OrderedList',
	'ATXHeading',
	'HTMLBlock',
	'SetextHeading',
];

/** The same parser with every block parser removed, for inline-only text such as titles and headings. */
export const obsidianInline = parser.configure([Strikethrough, Autolink, OBSIDIAN_INLINE, { remove: BLOCK_PARSERS }]);
