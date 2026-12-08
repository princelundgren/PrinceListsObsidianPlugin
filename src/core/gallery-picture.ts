import { PICTURE_EXTENSIONS, VIDEO_EXTENSIONS } from './picture';
import { embeddedFileLinks } from './picture-links';

export interface GalleryMediaLink {
	linkpath: string;
	kind: 'image' | 'video';
}

const GALLERY_MEDIA_EXTENSIONS = [...PICTURE_EXTENSIONS, ...VIDEO_EXTENSIONS];
const FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})/;

/**
 * Candidate vault picture and video linkpaths in an item's note lines, in reading order, skipping
 * fenced code blocks and inline code spans.
 */
export function itemMediaLinks(noteLines: readonly string[]): GalleryMediaLink[] {
	const plain: string[] = [];
	let fenceChar = '';
	let fenceLength = 0;
	for (const raw of noteLines) {
		if (fenceChar !== '') {
			const trimmed = raw.trim();
			if (isClosingFence(trimmed, fenceChar, fenceLength)) {
				fenceChar = '';
				fenceLength = 0;
			}
			continue;
		}
		const opened = FENCE_OPEN.exec(raw);
		if (opened) {
			const marker = opened[1] ?? '';
			// Backtick info strings cannot contain backticks in CommonMark.
			if (marker[0] !== '`' || !raw.slice(opened[0].length).includes('`')) {
				fenceChar = marker[0] ?? '';
				fenceLength = marker.length;
				continue;
			}
		}
		plain.push(stripInlineCode(raw));
	}
	return embeddedFileLinks(plain, GALLERY_MEDIA_EXTENSIONS).map(({ linkpath }) => {
		const ext = linkpath.slice(linkpath.lastIndexOf('.') + 1).toLowerCase();
		return { linkpath, kind: VIDEO_EXTENSIONS.includes(ext) ? 'video' : 'image' };
	});
}

/**
 * Candidate vault picture linkpaths in an item's note lines, in reading order, skipping fenced
 * code blocks and inline code spans.
 */
export function itemPictureLinks(noteLines: readonly string[]): string[] {
	return itemMediaLinks(noteLines)
		.filter((link) => link.kind === 'image')
		.map((link) => link.linkpath);
}

function isClosingFence(trimmed: string, char: string, minLength: number): boolean {
	if (trimmed.length < minLength) return false;
	for (let i = 0; i < trimmed.length; i++) if (trimmed[i] !== char) return false;
	return true;
}

function stripInlineCode(line: string): string {
	let out = '';
	let i = 0;
	while (i < line.length) {
		if (line[i] !== '`') {
			out += line[i];
			i++;
			continue;
		}
		let ticks = 1;
		while (line[i + ticks] === '`') ticks++;
		const close = findClosingTicks(line, i + ticks, ticks);
		if (close === -1) {
			out += line.slice(i, i + ticks);
			i += ticks;
		} else {
			out += ' '.repeat(close + ticks - i);
			i = close + ticks;
		}
	}
	return out;
}

function findClosingTicks(line: string, start: number, ticks: number): number {
	let i = start;
	while (i < line.length) {
		if (line[i] !== '`') {
			i++;
			continue;
		}
		let run = 1;
		while (line[i + run] === '`') run++;
		if (run === ticks) return i;
		i += run;
	}
	return -1;
}
