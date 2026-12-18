const ASCII_PUNCTUATION = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/;
const COMMONMARK_ESCAPE = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;
const MAX_PAREN_DEPTH = 32;

/** A Markdown inline image link found in a line: its columns [from, to) and destination. */
export interface MarkdownImageMatch {
	from: number;
	to: number;
	destination: string;
}

/**
 * Scans `text` for Markdown image links `![alt](dest title)`, allowing `<...>` or balanced-paren
 * destinations and double-quoted, single-quoted or parenthesized titles.
 */
export function scanMarkdownImages(text: string): MarkdownImageMatch[] {
	const matches: MarkdownImageMatch[] = [];
	let pos = 0;
	while (pos < text.length) {
		const from = text.indexOf('![', pos);
		if (from === -1) break;
		const closeBracket = text.indexOf(']', from + 2);
		if (closeBracket === -1) break;
		if (text[closeBracket + 1] !== '(') {
			pos = closeBracket + 1;
			continue;
		}
		const target = parseInlineTarget(text, closeBracket + 1);
		if (target === null) {
			pos = closeBracket + 2;
			continue;
		}
		matches.push({ from, to: target.end, destination: target.destination });
		pos = target.end;
	}
	return matches;
}

function parseInlineTarget(text: string, openParen: number): { end: number; destination: string } | null {
	let i = skipSpaces(text, openParen + 1);
	const dest = parseDestination(text, i);
	if (dest === null) return null;
	const afterDest = dest.end;
	i = skipSpaces(text, afterDest);
	const titleOpener = text[i];
	if (i > afterDest && (titleOpener === '"' || titleOpener === "'" || titleOpener === '(')) {
		const titleEnd = parseTitle(text, i);
		if (titleEnd === null) return null;
		i = skipSpaces(text, titleEnd);
	}
	if (text[i] !== ')') return null;
	return { end: i + 1, destination: dest.raw.replace(COMMONMARK_ESCAPE, '$1') };
}

function parseDestination(text: string, start: number): { end: number; raw: string } | null {
	let i = start;
	if (text[i] === '<') {
		i++;
		const contentStart = i;
		while (i < text.length) {
			const ch = text[i];
			if (ch === '\\' && isAsciiPunctuation(text[i + 1])) {
				i += 2;
				continue;
			}
			if (ch === '<' || ch === '\r' || ch === '\n') return null;
			if (ch === '>') return { end: i + 1, raw: text.slice(contentStart, i) };
			i++;
		}
		return null;
	}
	let depth = 0;
	while (i < text.length) {
		const ch = text[i];
		if (ch === '\\' && isAsciiPunctuation(text[i + 1])) {
			i += 2;
			continue;
		}
		if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') break;
		if (ch === '(') {
			depth++;
			if (depth > MAX_PAREN_DEPTH) return null;
			i++;
			continue;
		}
		if (ch === ')') {
			if (depth === 0) break;
			depth--;
			i++;
			continue;
		}
		i++;
	}
	if (depth !== 0 || (i === start && text[i] !== ')')) return null;
	return { end: i, raw: text.slice(start, i) };
}

function parseTitle(text: string, start: number): number | null {
	const open = text[start];
	const close = open === '(' ? ')' : open;
	let i = start + 1;
	while (i < text.length) {
		const ch = text[i];
		if (ch === '\\' && isAsciiPunctuation(text[i + 1])) {
			i += 2;
			continue;
		}
		if (open === '(' && ch === '(') return null;
		if (ch === close) return i + 1;
		i++;
	}
	return null;
}

function isAsciiPunctuation(ch: string | undefined): boolean {
	return ch !== undefined && ASCII_PUNCTUATION.test(ch);
}

function skipSpaces(text: string, i: number): number {
	while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
	return i;
}
