import { VIEW_KEY } from '../constants';
import { isYamlMapping } from './frontmatter';
import { splitLines, type Line } from './lines';
import type { FrontmatterShape, MarkerEdit } from './marker-edit';

export type GalleryViewRefusal = { refused: 'not-a-mapping' | 'multiline-value' | 'duplicate-key' | 'not-found' };

const GALLERY_LINE = `${VIEW_KEY}: gallery`;
const KEY_LINE = new RegExp(`^(?:${VIEW_KEY}|"${VIEW_KEY}"|'${VIEW_KEY}')[ \\t]*:(.*)$`);
const BLOCK_SCALAR = /^\s*[|>][-+0-9]*\s*(#.*)?$/;

/** Whether parsed YAML frontmatter enables gallery view (`princelists-view: gallery`). */
export function isGalleryValue(yaml: unknown): boolean {
	if (typeof yaml !== 'object' || yaml === null || Array.isArray(yaml)) return false;
	const value = (yaml as Record<string, unknown>)[VIEW_KEY];
	return typeof value === 'string' && value.trim().toLowerCase() === 'gallery';
}

/**
 * Plans setting or removing `princelists-view: gallery` in frontmatter, line by line.
 * Returns null when nothing needs to change.
 */
export function planGalleryView(text: string, frontmatter: FrontmatterShape | null, gallery: boolean): MarkerEdit | GalleryViewRefusal | null {
	if (!frontmatter?.isMapping) return { refused: 'not-a-mapping' };
	const lines = splitLines(text);
	const found = findViewLine(lines, frontmatter.closingLine);
	if (typeof found === 'string') return { refused: found };
	if (gallery) {
		if (found === null) return { start: frontmatter.closingLine, deleteCount: 0, insert: [GALLERY_LINE] };
		if (lines[found]?.text === GALLERY_LINE) return null;
		return { start: found, deleteCount: 1, insert: [GALLERY_LINE] };
	}
	if (found === null) return { refused: 'not-found' };
	return { start: found, deleteCount: 1, insert: [] };
}

/** Whether every frontmatter property except `princelists-view` parses identically in both values. */
export function onlyViewDiffers(was: unknown, now: unknown): boolean {
	const before = propertiesButView(was);
	const after = propertiesButView(now);
	if (!before || !after) return false;
	const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
	return [...keys].every((key) => JSON.stringify(before[key]) === JSON.stringify(after[key]));
}

/** The RunEdit kind for `edit` by line-count delta so `followRange` tracks open notes ranges. */
export function galleryEditKind(edit: MarkerEdit): 'insert' | 'delete' | 'change' {
	if (edit.insert.length > edit.deleteCount) return 'insert';
	return edit.insert.length < edit.deleteCount ? 'delete' : 'change';
}

function propertiesButView(yaml: unknown): Record<string, unknown> | null {
	if (!isYamlMapping(yaml)) return null;
	return Object.fromEntries(Object.entries((yaml ?? {}) as Record<string, unknown>).filter(([key]) => key !== VIEW_KEY));
}

function findViewLine(lines: readonly Line[], closingLine: number): number | 'multiline-value' | 'duplicate-key' | null {
	let found: number | null = null;
	for (let i = 1; i < closingLine; i++) {
		const value = KEY_LINE.exec((lines[i] as Line).text)?.[1];
		if (value === undefined) continue;
		if (found !== null) return 'duplicate-key';
		if (runsOverSeveralLines(value, lines[i + 1]?.text ?? '', i + 1 < closingLine)) return 'multiline-value';
		found = i;
	}
	return found;
}

function runsOverSeveralLines(value: string, next: string, nextIsInside: boolean): boolean {
	if (BLOCK_SCALAR.test(value)) return true;
	if (!nextIsInside) return false;
	return /^[ \t]/.test(next) || (value.trim() === '' && next.startsWith('- '));
}
