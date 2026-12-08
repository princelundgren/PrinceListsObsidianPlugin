import { Parser, type Node } from 'commonmark';

// Non-ASCII characters matched by JS `\s` that commonmark.js 0.31.2's OPENTAG / CLOSETAG regexes
// overlap with UNQUOTEDVALUE, causing cubic backtracking on lines like `<a x=\u00a0…` (#391,
// upstream commonmark/commonmark.js#315). CommonMark treats all of these as ordinary characters,
// not whitespace, so swapping them for a single-code-unit sentinel during parsing preserves every
// sourcepos and block boundary while avoiding the backtracking.
const NON_ASCII_SPACE = /[\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/g;

/** Parses `text` with commonmark.js without triggering cubic backtracking on non-ASCII whitespace (#391). */
export function parseMarkdown(text: string): Node {
	if (!text.includes('<') || !NON_ASCII_SPACE.test(text)) {
		NON_ASCII_SPACE.lastIndex = 0;
		return new Parser().parse(text);
	}
	NON_ASCII_SPACE.lastIndex = 0;
	const sentinel = pickSentinel(text);
	const origLines = text.split('\n');
	const lineSpaces = new Map<number, string[]>();
	const safeLines = origLines.map((line, index) => {
		if (!NON_ASCII_SPACE.test(line)) {
			NON_ASCII_SPACE.lastIndex = 0;
			return line;
		}
		NON_ASCII_SPACE.lastIndex = 0;
		const originals: string[] = [];
		const replaced = line.replace(NON_ASCII_SPACE, (ch) => {
			originals.push(ch);
			return sentinel;
		});
		lineSpaces.set(index, originals);
		return replaced;
	});
	const doc = new Parser().parse(safeLines.join('\n'));
	restoreBlockLiterals(doc, sentinel, lineSpaces);
	return doc;
}

function pickSentinel(text: string): string {
	for (let code = 0xe000; code <= 0xf8ff; code++) {
		const ch = String.fromCharCode(code);
		if (!text.includes(ch)) return ch;
	}
	return '\uE000';
}

function restoreBlockLiterals(doc: Node, sentinel: string, lineSpaces: Map<number, string[]>): void {
	const walker = doc.walker();
	for (let step = walker.next(); step; step = walker.next()) {
		const { node, entering } = step;
		if (!entering || !node.literal || !node.literal.includes(sentinel)) continue;
		const startLine = node.sourcepos ? node.sourcepos[0][0] - 1 : 0;
		const isFencedCode = node.type === 'code_block' && node.info !== null;
		const firstContentLine = isFencedCode ? startLine + 1 : startLine;
		const lines = node.literal.split('\n');
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i]!;
			if (!line.includes(sentinel)) continue;
			const originals = lineSpaces.get(firstContentLine + i);
			if (!originals) continue;
			let pos = 0;
			lines[i] = line.split(sentinel).reduce((acc, part, idx) => (idx === 0 ? part : acc + (originals[pos++] ?? sentinel) + part), '');
		}
		node.literal = lines.join('\n');
	}
}
