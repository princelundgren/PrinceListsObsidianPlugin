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
 * Scans `text` in linear time for Markdown image links `![alt](dest "title")`, allowing `<...>`
 * destinations as well as bare destinations with balanced or backslash-escaped parentheses.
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
		let i = skipSpaces(text, closeBracket + 2);
		let raw: string;
		if (text[i] === '<') {
			i++;
			const start = i;
			let closed = false;
			while (i < text.length) {
				const ch = text[i];
				if (ch === '\\' && isAsciiPunctuation(text[i + 1])) {
					i += 2;
					continue;
				}
				if (ch === '<' || ch === '\r' || ch === '\n') break;
				if (ch === '>') {
					closed = true;
					break;
				}
				i++;
			}
			if (!closed) {
				pos = closeBracket + 2;
				continue;
			}
			raw = text.slice(start, i);
			i++;
		} else {
			const start = i;
			let depth = 0;
			let tooDeep = false;
			while (i < text.length) {
				const ch = text[i];
				if (ch === '\\' && isAsciiPunctuation(text[i + 1])) {
					i += 2;
					continue;
				}
				if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') break;
				if (ch === '(') {
					depth++;
					if (depth > MAX_PAREN_DEPTH) {
						tooDeep = true;
						break;
					}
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
			if (tooDeep || i === start || depth !== 0) {
				pos = closeBracket + 2;
				continue;
			}
			raw = text.slice(start, i);
		}
		const afterDest = i;
		i = skipSpaces(text, i);
		if (i > afterDest && text[i] === '"') {
			i++;
			while (i < text.length) {
				const ch = text[i];
				if (ch === '\\' && isAsciiPunctuation(text[i + 1])) {
					i += 2;
					continue;
				}
				if (ch === '"') {
					i++;
					break;
				}
				i++;
			}
			i = skipSpaces(text, i);
		}
		if (text[i] !== ')') {
			pos = closeBracket + 2;
			continue;
		}
		matches.push({ from, to: i + 1, destination: raw.replace(COMMONMARK_ESCAPE, '$1') });
		pos = i + 1;
	}
	return matches;
}

function isAsciiPunctuation(ch: string | undefined): boolean {
	return ch !== undefined && ASCII_PUNCTUATION.test(ch);
}

function skipSpaces(text: string, i: number): number {
	while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
	return i;
}
