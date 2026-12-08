import { Parser, type Node } from 'commonmark';

// Non-ASCII characters matched by JS `\s` that commonmark.js 0.31.2's OPENTAG / CLOSETAG regexes
// overlap with UNQUOTEDVALUE, causing cubic backtracking on lines like `<a x=\u00a0…` (#391,
// upstream commonmark/commonmark.js#315). CommonMark's block structure and HTML tag rules treat
// all of these as ordinary characters, not whitespace, so swapping each distinct character for an
// unused single-code-unit sentinel during parsing preserves every sourcepos and block boundary
// while avoiding the backtracking.
const NON_ASCII_SPACE = /[\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/;
const NON_ASCII_SPACE_ALL = new RegExp(NON_ASCII_SPACE.source, 'g');

/** Parses `text` with commonmark.js without triggering cubic backtracking on non-ASCII whitespace (#391). */
export function parseMarkdown(text: string): Node {
	if (!text.includes('<') || !NON_ASCII_SPACE.test(text)) {
		return new Parser().parse(text);
	}
	const toSentinel = new Map<string, string>();
	const fromSentinel = new Map<string, string>();
	let nextCode = 0xe000;
	const sentinelFor = (ch: string): string => {
		const existing = toSentinel.get(ch);
		if (existing) return existing;
		while (nextCode <= 0xf8ff && text.includes(String.fromCharCode(nextCode))) nextCode++;
		const sentinel = String.fromCharCode(nextCode <= 0xf8ff ? nextCode++ : 0xe000);
		toSentinel.set(ch, sentinel);
		fromSentinel.set(sentinel, ch);
		return sentinel;
	};
	const doc = new Parser().parse(text.replace(NON_ASCII_SPACE_ALL, sentinelFor));
	restoreLiterals(doc, fromSentinel);
	return doc;
}

function restoreLiterals(doc: Node, fromSentinel: ReadonlyMap<string, string>): void {
	const pattern = new RegExp(`[${[...fromSentinel.keys()].join('')}]`, 'g');
	const restore = (value: string) => value.replace(pattern, (ch) => fromSentinel.get(ch) ?? ch);
	const walker = doc.walker();
	for (let step = walker.next(); step; step = walker.next()) {
		const { node, entering } = step;
		if (!entering) continue;
		if (node.literal) node.literal = restore(node.literal);
		if (node.info) node.info = restore(node.info);
		if (node.title) node.title = restore(node.title);
	}
}
