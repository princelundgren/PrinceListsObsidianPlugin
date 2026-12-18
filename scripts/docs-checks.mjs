// The docs check's rules, as pure functions. check-docs.mjs runs them on the repo and on pull
// request text.
import { dirname, join, normalize } from 'node:path/posix';

const BRITISH = new Map(`
	behaviour behavior, behaviours behaviors, behavioural behavioral,
	colour color, colours colors, coloured colored, colouring coloring, colourful colorful,
	favour favor, favours favors, favoured favored, favourite favorite, favourites favorites,
	favourable favorable, honour honor, honours honors, honoured honored,
	neighbour neighbor, neighbours neighbors, neighbouring neighboring, neighbourhood neighborhood,
	flavour flavor, flavours flavors, humour humor, labour labor, rumour rumor,
	endeavour endeavor, endeavours endeavors,
	centre center, centres centers, centred centered, metre meter, metres meters,
	litre liter, litres liters, theatre theater, fibre fiber,
	licence license, licences licenses, defence defense, defences defenses,
	offence offense, offences offenses,
	catalogue catalog, catalogues catalogs, catalogued cataloged,
	analyse analyze, analysed analyzed, analysing analyzing,
	travelled traveled, travelling traveling, traveller traveler, travellers travelers,
	cancelled canceled, cancelling canceling, labelled labeled, labelling labeling,
	modelled modeled, modelling modeling, signalled signaled, signalling signaling,
	levelled leveled, levelling leveling,
	grey gray, greys grays, greyed grayed, greying graying, greyish grayish,
	whilst while, amongst among, programme program, programmes programs,
	judgement judgment, judgements judgments, ageing aging, artefact artifact, artefacts artifacts,
	learnt learned, fulfil fulfill, fulfils fulfills, fulfilment fulfillment,
	enrol enroll, enrolment enrollment, skilful skillful,
	practise practice, practised practiced, practising practicing,
	focussed focused, focussing focusing, speciality specialty, orientated oriented
`.trim().split(/,\s*/).map((pair) => pair.split(' ')));

// Stems of -ise verbs. Only the stem plus an ending is listed, so "emphasis" itself stays allowed.
for (const stem of [
	'organis', 'recognis', 'realis', 'normalis', 'serialis', 'deserialis', 'initialis', 'summaris',
	'prioritis', 'customis', 'optimis', 'utilis', 'authoris', 'categoris', 'finalis', 'minimis',
	'maximis', 'standardis', 'synchronis', 'visualis', 'localis', 'apologis', 'capitalis', 'memoris',
	'sanitis', 'specialis', 'emphasis',
]) {
	for (const ending of ['e', 'ed', 'es', 'ing', 'er', 'ers', 'ation', 'ations', 'able']) {
		BRITISH.set(stem + ending, stem.slice(0, -1) + 'z' + ending);
	}
}

// Not \b, which knows only ASCII letters and would end a word at a letter like é.
const WORD = (alternatives) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, 'giu');

const LINE_BREAK = /\r\n|\r|\n/;
// A space, not '', so the text on either side of a span doesn't join into one word.
const withoutCodeSpans = (line) => line.replace(/(`+).*?\1/g, ' ');
// A URL can't be respelled.
const withoutUrls = (line) => line
	.replace(/<[a-z][a-z\d+.-]*:[^\s>]*>/gi, ' ')
	.replace(/https?:\/\/\S+/g, ' ');

const TEXT_RULES = [
	{
		// Prose only: code may quote a British spelling on purpose, as a search for it does.
		proseOnly: true,
		pattern: WORD([...BRITISH.keys()].join('|')),
		message: (match) => `British spelling "${match}": use "${BRITISH.get(match.toLowerCase())}"`,
	},
	{ pattern: /[åäöÅÄÖ]/gu, message: (match) => `non-English letter "${match}"` },
	{
		// The lookbehind lets URL paths such as example.com/home/ through, and leaves D:/Users/ to
		// the Windows rule. /home/runner/ is the GitHub Actions runner's home, which pasted CI logs
		// show.
		pattern: /(?<![\w.:-])(?:\/Users\/[\w.-]+|\/home\/(?!runner(?![\w.-]))[\w.-]+)/g,
		message: (match) => `local path "${match}"`,
	},
	// Windows ignores case in paths, and takes either slash.
	{ pattern: /(?<![\w.-])[a-z]:[\\/]users[\\/]/gi, message: (match) => `local path "${match}"` },
];

const finding = (path, line, message) => ({ path, line, message });

export function checkText(text, path) {
	const findings = [];
	const prose = new Map(proseWithoutLinks(text));
	text.split(LINE_BREAK).forEach((line, index) => {
		for (const { proseOnly, pattern, message } of TEXT_RULES) {
			const scanned = proseOnly ? withoutUrls(prose.get(index) ?? '') : line;
			// NFC, so a letter typed as a base letter plus a combining mark is caught too.
			for (const [match] of scanned.normalize('NFC').matchAll(pattern)) {
				findings.push(finding(path, index + 1, message(match)));
			}
		}
	});
	return findings;
}

// A thematic break, or the underline that makes the line above a heading.
const RULE_LINE = String.raw`(?:[-*_][ \t]*){3,}$|=+[ \t]*$`;
// A line that starts a block of its own, rather than carrying on the one above it.
const STARTS_BLOCK = new RegExp(String.raw`^[ \t]*(?:[-*+][ \t]|\d+[.)][ \t]|[#|<>]|${RULE_LINE})`);
// A line that no paragraph text can carry on from: a heading, table row, HTML or thematic break.
const ENDS_BLOCK = new RegExp(String.raw`^[ \t]*(?:[#|<]|${RULE_LINE})`);

// Obsidian's plugin browser keeps each line break in a README, so a wrapped paragraph breaks
// mid-sentence there.
export function checkReadmeParagraphs(text, path) {
	const findings = [];
	let above = null;
	for (const [index, line] of proseLines(text)) {
		const runsOn = above?.index === index - 1 && above.line.trim() !== '' && !ENDS_BLOCK.test(above.line);
		if (runsOn && line.trim() !== '' && !STARTS_BLOCK.test(line)) {
			findings.push(finding(path, index + 1, "paragraph runs on from the line above: Obsidian's plugin browser shows the break, so join the lines"));
		}
		above = { index, line };
	}
	return findings;
}

// Yields [lineIndex, line] for each line outside front matter and fenced code blocks. Fences
// follow CommonMark, except that an opener may be indented any amount, as in a list item.
function* proseLines(markdown) {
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

// GitHub's rule, as github-slugger implements it: strip the markup, lowercase, drop everything but
// letters, marks, digits, underscores, hyphens and spaces, then turn each space into a hyphen.
export function headingSlug(heading) {
	return stripInlineLinks(heading)
		.replace(/<[^>]*>/g, '')
		.replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')
		.trim()
		.toLowerCase()
		.replace(/[^\p{Alphabetic}\p{M}\p{Nd}\p{Pc}\- ]/gu, '')
		.replace(/ /g, '-');
}

export function headingAnchors(markdown) {
	const counts = new Map();
	const anchors = new Set();
	for (const [, line] of proseLines(markdown)) {
		const heading = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(line);
		if (!heading) {
			continue;
		}
		const base = headingSlug(heading[1] ?? '');
		let anchor = base;
		while (counts.has(anchor)) {
			counts.set(base, counts.get(base) + 1);
			anchor = `${base}-${counts.get(base)}`;
		}
		counts.set(anchor, 0);
		anchors.add(anchor);
	}
	return anchors;
}

// The link's target path from the repo root, and its fragment, or null when it has none.
function resolveLink(from, rawTarget) {
	const hashAt = rawTarget.indexOf('#');
	const pathPart = (hashAt === -1 ? rawTarget : rawTarget.slice(0, hashAt)).replace(/\?.*/, '');
	const fragment = hashAt === -1 ? null : decodeURIComponent(rawTarget.slice(hashAt + 1));
	const decoded = decodeURIComponent(pathPart);
	if (decoded === '') {
		return { target: from, fragment };
	}
	const joined = decoded.startsWith('/') ? decoded.slice(1) || '.' : join(dirname(from), decoded);
	return { target: normalize(joined).replace(/(.)\/$/, '$1'), fragment };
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

function* scanRefDefs(markdown) {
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

function stripInlineLinks(text) {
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

function* findInlineLinks(line) {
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

function* proseWithoutLinks(markdown) {
	for (const { index, line, refDest } of scanRefDefs(markdown)) {
		if (refDest) {
			yield [index, withoutCodeSpans(`${line.slice(0, refDest.start)} ${line.slice(refDest.next)}`)];
		} else {
			yield [index, stripInlineLinkTargets(withoutCodeSpans(line))];
		}
	}
}

// docs maps each checked Markdown path to its text; files holds every path in the repo.
export function checkLinks(docs, files) {
	const findings = [];
	const anchorCache = new Map();
	const anchorsOf = (path) => {
		if (!anchorCache.has(path)) {
			anchorCache.set(path, headingAnchors(docs.get(path)));
		}
		return anchorCache.get(path);
	};
	const exists = (path) => path === '.' || files.has(path) || [...files].some((p) => p.startsWith(`${path}/`));

	for (const [path, text] of docs) {
		for (const { index, line, refDest } of scanRefDefs(text)) {
			const targets = refDest
				? [refDest.target]
				: [...findInlineLinks(withoutCodeSpans(line))].map((link) => link.target);
			for (const rawTarget of targets) {
				if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(rawTarget)) {
					continue;
				}
				const report = (problem) => findings.push(finding(path, index + 1, `broken link "${rawTarget}": ${problem}`));
				let link;
				try {
					link = resolveLink(path, rawTarget);
				} catch (error) {
					if (!(error instanceof URIError)) {
						throw error;
					}
					report('bad percent-encoding');
					continue;
				}
				const { target, fragment } = link;
				if (!exists(target)) {
					report(`no file ${target}`);
				} else if (fragment && docs.has(target) && !anchorsOf(target).has(fragment)) {
					report(`no heading #${fragment} in ${target}`);
				}
			}
		}
	}
	return findings;
}

// Owner and repo match in any case, as GitHub serves them; checkRawLinks checks the branch exactly.
const RAW_LINK = /https:\/\/raw\.githubusercontent\.com\/princelundgren\/prince-lists-obsidian-plugin\/((?:refs\/heads\/)?main)\/([^\s"'<>)?#]*[^\s"'<>)?#.,;:!])/gi;

// Reports raw.githubusercontent.com links to this repo's main whose file isn't in files; checkLinks skips URLs.
export function checkRawLinks(docs, files) {
	const findings = [];
	for (const [path, text] of docs) {
		for (const [index, line] of proseLines(text)) {
			for (const [url, branch, encoded] of withoutCodeSpans(line).matchAll(RAW_LINK)) {
				if (branch !== 'main' && branch !== 'refs/heads/main') {
					continue;
				}
				const report = (problem) => findings.push(finding(path, index + 1, `broken link "${url}": ${problem}`));
				let target;
				try {
					target = decodeURIComponent(encoded);
				} catch (error) {
					if (!(error instanceof URIError)) {
						throw error;
					}
					report('bad percent-encoding');
					continue;
				}
				if (!files.has(target)) {
					report(`no file ${target}`);
				}
			}
		}
	}
	return findings;
}

export const PR_PARTS = [
	'What does this PR do?',
	'Why is this change needed?',
	'How was this tested?',
	'Steps to reproduce',
	'Related tickets and links',
];
const MAX_PR_WORDS = 400;

// Removes comments but keeps a code span whole, so a <!-- inside one, which GitHub shows as text,
// hides nothing and its words still count. An unclosed comment runs to the end, as in HTML.
// Newlines stay, so line numbers still hold.
const withoutComments = (text) => text.replace(
	/(`+)[^\r\n]*?\1|<!--[\s\S]*?(?:-->|$)/g,
	(match, ticks) => ticks ? match : match.replace(/[^\r\n]/g, ''),
);

export function checkPullRequestTitle(title) {
	return checkText(title, 'PR title');
}

export function checkPullRequestBody(body) {
	const findings = checkText(body, 'PR body');
	const lines = withoutComments(body).split(LINE_BREAK);
	const headingLines = PR_PARTS.map(() => -1);
	let from = 0;
	PR_PARTS.forEach((part, i) => {
		const at = lines.findIndex((line, index) => index >= from && line.trim() === `## ${part}`);
		if (at === -1) {
			findings.push(finding('PR body', 1, `the "## ${part}" part is missing or out of order`));
		} else {
			headingLines[i] = at;
			from = at + 1;
		}
	});
	headingLines.forEach((at, i) => {
		if (at === -1) {
			return;
		}
		const next = lines.findIndex((line, index) => index > at && /^ {0,3}#{1,2}[ \t]/.test(line));
		const content = lines.slice(at + 1, next === -1 ? lines.length : next);
		if (!content.some((line) => line.trim() !== '')) {
			findings.push(finding('PR body', at + 1, `the "## ${PR_PARTS[i]}" part is empty`));
		}
	});
	// Counted like wc -w. There's no minimum, so a small change can stay short.
	const words = lines.join('\n').split(/\s+/).filter(Boolean).length;
	if (words > MAX_PR_WORDS) {
		findings.push(finding('PR body', 1, `${words} words; the limit is ${MAX_PR_WORDS}`));
	}
	return findings;
}
