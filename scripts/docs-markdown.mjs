// Pure Markdown syntax helpers for the docs check: prose lines, inline code spans, and
// CommonMark inline links and reference definitions.

export const LINE_BREAK = /\r\n|\r|\n/;
// A space, not '', so the text on either side of a span doesn't join into one word.
export const withoutCodeSpans = (line) => line.replace(/(`+).*?\1/g, ' ');

// Yields [lineIndex, line] for each line outside front matter and fenced code blocks. Fences
// follow CommonMark, except that an opener may be indented any amount, as in a list item.
export function* proseLines(markdown) {
	const lines = markdown.split(LINE_BREAK);
	let index = 0;
	if (lines[0] === '---') {
		index = lines.indexOf('---', 1) + 1;
	}
	let fence = null;
	for (; index < lines.length; index++) {
		const line = lines[index];
		if (fence) {
			const closer = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
			if (closer && closer[0] === fence[0] && closer.length >= fence.length) {
				fence = null;
			}
			continue;
		}
		const opener = /^[ \t]*(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(line);
		if (opener) {
			fence = opener[1] ?? opener[2];
		} else {
			yield [index, line];
		}
	}
}

const LINK_TITLE = /^[ \t]+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\))/;
// Leading [^...] is skipped so GFM/Obsidian footnote definitions aren't read as link targets.
const REF_DEF_START = /^ {0,3}\[(?!\^)[ \t]*(?:\\.|[^[\]\\\s])(?:\\.|[^[\]\\])*\]:[ \t]*/;
const ESCAPED_PUNCT = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;
const IS_ESCAPABLE = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/;

function isEscaped(text, index) {
	let slashes = 0;
	while (index - 1 - slashes >= 0 && text[index - 1 - slashes] === '\\') {
		slashes++;
	}
	return slashes % 2 === 1;
}

function readLinkDestination(text, start) {
	if (text[start] === '<') {
		for (let i = start + 1; i < text.length; i++) {
			if (text[i] === '\\' && IS_ESCAPABLE.test(text[i + 1] ?? '')) {
				i++;
			} else if (text[i] === '<') {
				return null;
			} else if (text[i] === '>') {
				return { target: text.slice(start + 1, i).replace(ESCAPED_PUNCT, '$1'), next: i + 1 };
			}
		}
		return null;
	}
	let i = start;
	let depth = 0;
	for (; i < text.length; i++) {
		const ch = text[i];
		if (ch === '\\' && IS_ESCAPABLE.test(text[i + 1] ?? '')) {
			i++;
		} else if (ch === '(') {
			if (++depth > 32) {
				return null;
			}
		} else if (ch === ')') {
			if (depth === 0) {
				break;
			}
			depth--;
		} else if (/\s/.test(ch) || ch === '<' || ch === '>') {
			break;
		}
	}
	return depth === 0 && i > start
		? { target: text.slice(start, i).replace(ESCAPED_PUNCT, '$1'), next: i }
		: null;
}

function readInlineLink(text, openParen) {
	if (text[openParen] !== '(') {
		return null;
	}
	let start = openParen + 1;
	while (text[start] === ' ' || text[start] === '\t') {
		start++;
	}
	const dest = readLinkDestination(text, start);
	if (!dest) {
		return null;
	}
	const after = text.slice(dest.next);
	const title = LINK_TITLE.exec(after)?.[0].length ?? 0;
	const close = /^[ \t]*\)/.exec(after.slice(title));
	return close ? { target: dest.target, next: dest.next + title + close[0].length } : null;
}

function readRefDestination(line, start) {
	const dest = readLinkDestination(line, start);
	return dest && /^[ \t]*$/.test(line.slice(dest.next).replace(LINK_TITLE, '')) ? dest : null;
}

// Yields { index, line, refDest } for each prose line, where refDest is { start, target, next }
// for a single-line or wrapped CommonMark §4.7 reference definition destination, or null.
export function* scanRefDefs(markdown) {
	let pendingRefLine = null;
	for (const [index, line] of proseLines(markdown)) {
		const isWrappedDest = pendingRefLine !== null && pendingRefLine === index - 1;
		pendingRefLine = null;
		if (isWrappedDest) {
			const start = line.search(/[^ \t]/);
			const dest = start === -1 ? null : readRefDestination(line, start);
			if (dest) {
				yield { index, line, refDest: { start, ...dest } };
				continue;
			}
		}
		const ref = REF_DEF_START.exec(line);
		if (ref) {
			if (ref[0].length === line.length) {
				pendingRefLine = index;
				yield { index, line, refDest: null };
				continue;
			}
			const dest = readRefDestination(line, ref[0].length);
			if (dest) {
				yield { index, line, refDest: { start: ref[0].length, ...dest } };
				continue;
			}
		}
		yield { index, line, refDest: null };
	}
}

function findLinkClose(text, open) {
	for (let j = open + 1; j < text.length; j++) {
		if (text[j] === '\\' && IS_ESCAPABLE.test(text[j + 1] ?? '')) {
			j++;
		} else if (text[j] === '[') {
			return -1;
		} else if (text[j] === ']') {
			return j;
		}
	}
	return -1;
}

// Replaces inline Markdown links and images with their label text.
export function stripInlineLinks(text) {
	let out = '';
	let i = 0;
	while (i < text.length) {
		const open = text.indexOf('[', i);
		if (open === -1) {
			return out + text.slice(i);
		}
		if (!isEscaped(text, open)) {
			const close = findLinkClose(text, open);
			if (close !== -1) {
				const link = readInlineLink(text, close + 1);
				if (link) {
					const bang = open > i && text[open - 1] === '!' && !isEscaped(text, open - 1) ? 1 : 0;
					out += text.slice(i, open - bang) + text.slice(open + 1, close);
					i = link.next;
					continue;
				}
			}
		}
		out += text.slice(i, open + 1);
		i = open + 1;
	}
	return out;
}

// Yields { at, target, next } for each unescaped inline link destination on a line.
export function* findInlineLinks(line) {
	for (let at = line.indexOf(']('); at !== -1;) {
		if (!isEscaped(line, at)) {
			const link = readInlineLink(line, at + 1);
			if (link) {
				yield { at, ...link };
				at = line.indexOf('](', link.next);
				continue;
			}
		}
		at = line.indexOf('](', at + 2);
	}
}

function stripInlineLinkTargets(line) {
	let out = '';
	let i = 0;
	for (const { at, next } of findInlineLinks(line)) {
		out += `${line.slice(i, at)}] `;
		i = next;
	}
	return out + line.slice(i);
}

// Yields [lineIndex, line] for each prose line, with code spans and link targets stripped.
export function* proseWithoutLinks(markdown) {
	for (const { index, line, refDest } of scanRefDefs(markdown)) {
		if (refDest) {
			yield [index, withoutCodeSpans(`${line.slice(0, refDest.start)} ${line.slice(refDest.next)}`)];
		} else {
			yield [index, stripInlineLinkTargets(withoutCodeSpans(line))];
		}
	}
}
