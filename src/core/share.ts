import { headingText, visibleSections, type ListRow, type RowFilter, type SectionRows } from './display';
import { getItemNotes } from './edit-items';
import type { InheritedTags } from './inherited-tags';
import { isDoneStatus, parseItemLine, splitTail, tailFields } from './item-line';
import type { Line } from './lines';
import { itemAt, type ListModel } from './parse';
import { byList, type ScheduledItem } from './schedule';

const STRIPPED_TAIL_FIELD = /^(?:🆔|⛔|✅|❌)\uFE0F?/;

/** What the Schedule currently shows, ready to format as plain text. */
export type SharedScheduleInput =
	| {
		mode: 'groups';
		groups: readonly { name: string; items: readonly ScheduledItem[] }[];
		byList: boolean;
	}
	| {
		mode: 'day';
		dayLabel: string;
		items: readonly ScheduledItem[];
		byList: boolean;
	};

/** Formats one item (with its notes) as readable plain text, or null if not an item or empty. */
export function formatSharedItem(lines: readonly Line[], model: ListModel, titleLine: number): string | null {
	const item = itemAt(model, titleLine);
	const raw = item ? lines[item.titleLine]?.text : undefined;
	if (!item || raw === undefined) return null;
	return formatRawItem(raw, getItemNotes(lines, item));
}

/**
 * Formats the list's currently shown sections as clean plain text, respecting active filters and
 * `showArchived` while ignoring collapsed headings. Returns null when nothing is visible.
 */
export function formatSharedList(
	lines: readonly Line[],
	model: ListModel,
	now: Date,
	filter: RowFilter,
	inherited: InheritedTags,
	listTitle?: string,
): string | null {
	const sections = visibleSections(lines, model, now, { ...filter, collapsed: new Set() }, inherited);
	const blocks = sections.map((section) => formatSection(lines, model, section)).filter((text): text is string => text !== null);
	if (blocks.length === 0) return null;
	const title = listTitle?.trim() ?? '';
	return title ? `${title}\n\n${blocks.join('\n\n')}` : blocks.join('\n\n');
}

/**
 * Formats one heading's section as clean plain text, respecting active filters and `showArchived`
 * while ignoring whether the heading is collapsed. Returns null when the section has no visible rows.
 */
export function formatSharedSection(
	lines: readonly Line[],
	model: ListModel,
	now: Date,
	filter: RowFilter,
	inherited: InheritedTags,
	headingLine: number,
): string | null {
	const sections = visibleSections(lines, model, now, { ...filter, collapsed: new Set() }, inherited);
	const section = sections.find((entry) => entry.heading?.line === headingLine);
	if (!section) return null;
	return formatSection(lines, model, section);
}

/**
 * Formats the selected items and headings in file order as clean plain text.
 * Returns null when no selected row produces shareable text.
 */
export function formatSharedSelection(lines: readonly Line[], model: ListModel, rows: readonly number[]): string | null {
	const unique = [...new Set(rows)].sort((a, b) => a - b);
	const headingLines = new Set(model.sections.flatMap((section) => (section.headingLine === null ? [] : [section.headingLine])));
	const parts: { kind: 'heading' | 'item'; text: string }[] = [];
	for (const line of unique) {
		if (headingLines.has(line)) {
			const text = headingText(lines, line).trim();
			if (text) parts.push({ kind: 'heading', text });
			continue;
		}
		const formatted = formatSharedItem(lines, model, line);
		if (formatted !== null) parts.push({ kind: 'item', text: formatted });
	}
	if (parts.length === 0) return null;
	const out: string[] = [];
	for (let i = 0; i < parts.length; i++) {
		const part = parts[i] as { kind: 'heading' | 'item'; text: string };
		if (i > 0 && part.kind === 'heading') out.push('');
		out.push(part.text);
	}
	return out.join('\n');
}

/** Formats what the Schedule currently shows as clean plain text, or null when empty. */
export function formatSharedSchedule(input: SharedScheduleInput): string | null {
	if (input.mode === 'day') {
		const body = formatScheduledItems(input.items, input.byList);
		if (!body) return null;
		const header = input.dayLabel.trim() ? `Schedule — ${input.dayLabel.trim()}` : 'Schedule';
		return `${header}\n\n${body}`;
	}
	const groups: string[] = [];
	for (const group of input.groups) {
		const body = formatScheduledItems(group.items, input.byList);
		if (body) groups.push(`${group.name}\n${body}`);
	}
	if (groups.length === 0) return null;
	return `Schedule\n\n${groups.join('\n\n')}`;
}

function formatSection(lines: readonly Line[], model: ListModel, section: SectionRows): string | null {
	const body = formatRows(lines, model, section.rows);
	if (!body) return null;
	const heading = section.heading?.text.trim() ?? '';
	return heading ? `${heading}\n${body}` : body;
}

function formatRows(lines: readonly Line[], model: ListModel, rows: readonly ListRow[]): string | null {
	const chunks: { kind: 'item' | 'block'; text: string }[] = [];
	for (const row of rows) {
		if (row.kind === 'item') {
			const item = itemAt(model, row.titleLine);
			const raw = lines[row.titleLine]?.text;
			const notes = item ? getItemNotes(lines, item) : '';
			const formatted = raw !== undefined ? formatRawItem(raw, notes) : formatItemText(row.done, row.title, notes);
			if (formatted !== null) chunks.push({ kind: 'item', text: formatted });
		} else {
			const text = row.text.trim();
			if (text) chunks.push({ kind: 'block', text });
		}
	}
	if (chunks.length === 0) return null;
	const out: string[] = [];
	for (let i = 0; i < chunks.length; i++) {
		const chunk = chunks[i] as { kind: 'item' | 'block'; text: string };
		const prev = i > 0 ? chunks[i - 1] : null;
		if (prev && (prev.kind === 'block' || chunk.kind === 'block')) out.push('');
		out.push(chunk.text);
	}
	return out.join('\n');
}

function formatScheduledItems(items: readonly ScheduledItem[], groupedByList: boolean): string | null {
	if (items.length === 0) return null;
	if (!groupedByList) {
		const formatted = items
			.map((item) => {
				const content = cleanItemContent(item.line) ?? item.title.trim();
				if (!content && !item.notes.trim()) return null;
				const label = content ? `${content} (${item.listName})` : `(${item.listName})`;
				return formatItemText(item.done, label, item.notes);
			})
			.filter((text): text is string => text !== null);
		return formatted.length > 0 ? formatted.join('\n') : null;
	}
	const listBlocks: string[] = [];
	for (const group of byList(items)) {
		const formatted = group.items
			.map((item) => formatRawItem(item.line, item.notes))
			.filter((text): text is string => text !== null);
		if (formatted.length > 0) listBlocks.push(`${group.listName}\n${formatted.join('\n')}`);
	}
	return listBlocks.length > 0 ? listBlocks.join('\n\n') : null;
}

function formatRawItem(rawLine: string, rawNotes: string): string | null {
	const parts = parseItemLine(rawLine);
	if (!parts) return null;
	const content = cleanItemParts(parts);
	return formatItemText(isDoneStatus(parts.status), content, rawNotes);
}

function cleanItemContent(rawLine: string): string | null {
	const parts = parseItemLine(rawLine);
	return parts ? cleanItemParts(parts) : null;
}

function cleanItemParts(parts: NonNullable<ReturnType<typeof parseItemLine>>): string {
	const head = `${parts.title}${parts.end}`.trim();
	const { fields } = splitTail(parts.tail);
	const kept = tailFields(fields)
		.map(({ from, to }) => fields.slice(from, to))
		.filter((field) => !STRIPPED_TAIL_FIELD.test(field));
	return [head, ...kept].filter((part) => part !== '').join(' ');
}

function formatItemText(done: boolean, rawTitle: string, rawNotes: string): string | null {
	const title = rawTitle.trim();
	const notes = formatNotes(rawNotes);
	if (!title && !notes) return null;
	const box = done ? '- [x]' : '- [ ]';
	const head = title ? `${box} ${title}` : box;
	return notes ? `${head}\n${notes}` : head;
}

function formatNotes(rawNotes: string): string {
	const trimmed = rawNotes.replace(/[ \t\r\n]+$/, '');
	if (trimmed === '') return '';
	return trimmed
		.split(/\r?\n/)
		.map((line) => (line.trim() === '' ? '' : `  ${line}`))
		.join('\n');
}
