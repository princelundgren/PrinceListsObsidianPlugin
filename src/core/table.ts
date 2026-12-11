export type TableAlign = 'none' | 'left' | 'center' | 'right';

export interface CellSpan {
	from: number;
	to: number;
	raw: string;
	display: string;
}

export interface ParsedTableRow {
	indent: string;
	hasLeadingPipe: boolean;
	hasTrailingPipe: boolean;
	cells: readonly CellSpan[];
}

export interface ParsedTable {
	lines: readonly string[];
	leadingIndent: string;
	colCount: number;
	alignments: readonly TableAlign[];
	delimiter: ParsedTableRow;
	rows: readonly ParsedTableRow[];
}

// GFM delimiter row rule, shared with src/core/drawn-blocks.ts.
export const TABLE_DELIMITER = /^\s*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?[ \t]*$/;
const LEADING_WS = /^[ \t]*/;

export function parseTable(lines: readonly string[]): ParsedTable | null {
	if (lines.length < 2) return null;
	const headerLine = lines[0] ?? '';
	const delimiterLine = lines[1] ?? '';
	if (!hasUnescapedPipe(headerLine) || !TABLE_DELIMITER.test(delimiterLine)) return null;
	const header = parseRow(headerLine);
	const delimiter = parseRow(delimiterLine);
	if (header.cells.length === 0 || header.cells.length !== delimiter.cells.length) return null;
	const alignments = delimiter.cells.map((cell) => alignOf(cell.raw));
	const bodyRows = lines.slice(2).map((line) => parseRow(line));
	return {
		lines,
		leadingIndent: header.indent,
		colCount: header.cells.length,
		alignments,
		delimiter,
		rows: [header, ...bodyRows],
	};
}

export function isTableRowEmpty(table: ParsedTable, row: number): boolean {
	const parsed = table.rows[row];
	if (!parsed) return true;
	const visible = parsed.cells.slice(0, table.colCount);
	return visible.every((cell) => cell.display.trim() === '');
}

export function editTableCell(lines: readonly string[], row: number, col: number, nextDisplay: string): string[] | null {
	const table = parseTable(lines);
	if (!table || row < 0 || row >= table.rows.length || col < 0 || col >= table.colCount) return null;
	const lineIndex = row === 0 ? 0 : row + 1;
	const line = lines[lineIndex]!;
	const parsedRow = table.rows[row]!;

	if (col >= parsedRow.cells.length) {
		const missing = col - parsedRow.cells.length;
		const escaped = formatCellValue(nextDisplay, false);
		const trimmed = line.replace(/[ \t]+$/, '');
		const suffix = line.slice(trimmed.length);
		const sep = parsedRow.hasTrailingPipe || (parsedRow.hasLeadingPipe && parsedRow.cells.length === 0) ? '' : ' |';
		const padded = `${trimmed}${sep}${'  |'.repeat(missing)} ${escaped} |${suffix}`;
		return replaceLine(lines, lineIndex, padded);
	}

	const cell = parsedRow.cells[col]!;
	const hasClosingPipe = col + 1 < parsedRow.cells.length || parsedRow.hasTrailingPipe;
	const charAfter = line[cell.to];
	const unpaddedClose = hasClosingPipe && charAfter === '|';
	const escaped = formatCellValue(nextDisplay, unpaddedClose);
	let updated = line.slice(0, cell.from) + escaped + line.slice(cell.to);
	updated = ensureOuterPipes(updated, parsedRow.indent, parsedRow.hasLeadingPipe, parsedRow.hasTrailingPipe, col, parsedRow.cells.length, escaped === '');
	return replaceLine(lines, lineIndex, updated);
}

export function insertTableRow(lines: readonly string[], atRow: number): string[] | null {
	const table = parseTable(lines);
	if (!table || atRow < 1 || atRow > table.rows.length) return null;
	const blank = `${table.leadingIndent}|${'  |'.repeat(table.colCount)}`;
	const lineIndex = atRow + 1;
	return [...lines.slice(0, lineIndex), blank, ...lines.slice(lineIndex)];
}

export function deleteTableRow(lines: readonly string[], row: number): string[] | null {
	const table = parseTable(lines);
	if (!table || row < 1 || row >= table.rows.length) return null;
	const lineIndex = row + 1;
	return [...lines.slice(0, lineIndex), ...lines.slice(lineIndex + 1)];
}

export function duplicateTableRow(lines: readonly string[], row: number): string[] | null {
	const table = parseTable(lines);
	if (!table || row < 0 || row >= table.rows.length) return null;
	const sourceLine = lines[row === 0 ? 0 : row + 1]!;
	const insertAt = row === 0 ? 2 : row + 2;
	return [...lines.slice(0, insertAt), sourceLine, ...lines.slice(insertAt)];
}

export function moveTableRow(lines: readonly string[], fromRow: number, toRow: number): string[] | null {
	const table = parseTable(lines);
	if (!table || fromRow < 1 || fromRow >= table.rows.length || toRow < 1 || toRow >= table.rows.length) return null;
	if (fromRow === toRow) return [...lines];
	const body = lines.slice(2);
	const [moved] = body.splice(fromRow - 1, 1);
	body.splice(toRow - 1, 0, moved!);
	return [lines[0]!, lines[1]!, ...body];
}

export function insertTableColumn(lines: readonly string[], atCol: number): string[] | null {
	const table = parseTable(lines);
	if (!table || atCol < 0 || atCol > table.colCount) return null;
	return lines.map((_, i) => {
		const isDelim = i === 1;
		const parsedRow = i === 0 ? table.rows[0]! : isDelim ? table.delimiter : table.rows[i - 1]!;
		const values = padCells(parsedRow, table.colCount, isDelim);
		const extra = parsedRow.cells.slice(table.colCount).map((c) => c.raw);
		values.splice(atCol, 0, isDelim ? '---' : '');
		return rebuildRow(parsedRow, [...values, ...extra], table.colCount + 1);
	});
}

export function deleteTableColumn(lines: readonly string[], col: number): string[] | null {
	const table = parseTable(lines);
	if (!table || table.colCount <= 1 || col < 0 || col >= table.colCount) return null;
	const nextColCount = table.colCount - 1;
	return lines.map((_, i) => {
		const isDelim = i === 1;
		const parsedRow = i === 0 ? table.rows[0]! : isDelim ? table.delimiter : table.rows[i - 1]!;
		const values = parsedRow.cells.map((c) => c.raw);
		if (col < values.length) values.splice(col, 1);
		const forceOuter = nextColCount === 1 && !parsedRow.hasTrailingPipe;
		return rebuildRow(parsedRow, values, nextColCount, forceOuter);
	});
}

export function duplicateTableColumn(lines: readonly string[], col: number): string[] | null {
	const table = parseTable(lines);
	if (!table || col < 0 || col >= table.colCount) return null;
	return lines.map((_, i) => {
		const isDelim = i === 1;
		const parsedRow = i === 0 ? table.rows[0]! : isDelim ? table.delimiter : table.rows[i - 1]!;
		const values = padCells(parsedRow, Math.max(col + 1, Math.min(parsedRow.cells.length, table.colCount)), isDelim);
		const extra = parsedRow.cells.slice(table.colCount).map((c) => c.raw);
		const copy = values[col] ?? (isDelim ? '---' : '');
		values.splice(col + 1, 0, copy);
		return rebuildRow(parsedRow, [...values, ...extra], table.colCount + 1);
	});
}

export function moveTableColumn(lines: readonly string[], fromCol: number, toCol: number): string[] | null {
	const table = parseTable(lines);
	if (!table || fromCol < 0 || fromCol >= table.colCount || toCol < 0 || toCol >= table.colCount) return null;
	if (fromCol === toCol) return [...lines];
	const needLen = Math.max(fromCol, toCol) + 1;
	const minCol = Math.min(fromCol, toCol);
	return lines.map((line, i) => {
		const isDelim = i === 1;
		const parsedRow = i === 0 ? table.rows[0]! : isDelim ? table.delimiter : table.rows[i - 1]!;
		if (!isDelim && parsedRow.cells.length <= minCol) return line;
		const visible = parsedRow.cells.slice(0, table.colCount).map((c) => c.raw);
		while (visible.length < needLen) visible.push('');
		const extra = parsedRow.cells.slice(table.colCount).map((c) => c.raw);
		const [moved] = visible.splice(fromCol, 1);
		visible.splice(toCol, 0, moved!);
		return rebuildRow(parsedRow, [...visible, ...extra], table.colCount);
	});
}

export function setTableAlignment(lines: readonly string[], col: number, align: TableAlign): string[] | null {
	const table = parseTable(lines);
	if (!table || col < 0 || col >= table.colCount) return null;
	const cell = table.delimiter.cells[col];
	if (!cell) return null;
	const token = align === 'left' ? ':---' : align === 'center' ? ':---:' : align === 'right' ? '---:' : '---';
	const delimLine = lines[1]!;
	const updated = delimLine.slice(0, cell.from) + token + delimLine.slice(cell.to);
	return replaceLine(lines, 1, updated);
}

const tableCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function sortTableByColumn(lines: readonly string[], col: number, direction: 'asc' | 'desc'): string[] | null {
	const table = parseTable(lines);
	if (!table || col < 0 || col >= table.colCount) return null;
	if (table.rows.length <= 2) return [...lines];
	const keyed = table.rows.slice(1).map((row, idx) => ({
		line: lines[idx + 2]!,
		key: row.cells[col]?.display.trim() ?? '',
	}));
	keyed.sort((a, b) => {
		if (a.key === '' && b.key === '') return 0;
		if (a.key === '') return 1;
		if (b.key === '') return -1;
		const cmp = tableCollator.compare(a.key, b.key);
		return direction === 'asc' ? cmp : -cmp;
	});
	return [lines[0]!, lines[1]!, ...keyed.map((entry) => entry.line)];
}

function parseRow(line: string): ParsedTableRow {
	const indent = LEADING_WS.exec(line)?.[0] ?? '';
	let trimmedEnd = line.length;
	while (trimmedEnd > indent.length && (line[trimmedEnd - 1] === ' ' || line[trimmedEnd - 1] === '\t')) trimmedEnd--;

	const pipes: number[] = [];
	let isEscaped = false;
	for (let i = indent.length; i < trimmedEnd; i++) {
		const ch = line[i]!;
		if (ch === '|' && !isEscaped) pipes.push(i);
		isEscaped = !isEscaped && ch === '\\';
	}

	const hasLeadingPipe = pipes[0] === indent.length;
	if (hasLeadingPipe && pipes.length === 1 && trimmedEnd === indent.length + 1) {
		return { indent, hasLeadingPipe: true, hasTrailingPipe: false, cells: [] };
	}
	const lastPipe = pipes[pipes.length - 1];
	const hasTrailingPipe = lastPipe !== undefined && lastPipe === trimmedEnd - 1 && !(hasLeadingPipe && pipes.length === 1);

	const innerPipes = pipes.slice(hasLeadingPipe ? 1 : 0, hasTrailingPipe ? -1 : pipes.length);
	const starts = [hasLeadingPipe ? indent.length + 1 : indent.length, ...innerPipes.map((p) => p + 1)];
	const ends = [...innerPipes, hasTrailingPipe ? trimmedEnd - 1 : trimmedEnd];

	const cells: CellSpan[] = starts.map((rawFrom, idx) => {
		const rawTo = ends[idx]!;
		let from = rawFrom;
		let to = rawTo;
		while (from < to && (line[from] === ' ' || line[from] === '\t')) from++;
		while (to > from && (line[to - 1] === ' ' || line[to - 1] === '\t')) to--;
		if (from === to && rawTo > rawFrom) {
			from = line[rawFrom] === ' ' ? rawFrom + 1 : rawFrom;
			to = from;
		}
		const raw = line.slice(from, to);
		return { from, to, raw, display: unescapePipes(raw) };
	});

	return { indent, hasLeadingPipe, hasTrailingPipe, cells };
}

function alignOf(raw: string): TableAlign {
	const left = raw.startsWith(':');
	const right = raw.endsWith(':');
	if (left && right) return 'center';
	if (left) return 'left';
	if (right) return 'right';
	return 'none';
}

function hasUnescapedPipe(line: string): boolean {
	let isEscaped = false;
	for (const ch of line) {
		if (ch === '|' && !isEscaped) return true;
		isEscaped = !isEscaped && ch === '\\';
	}
	return false;
}

function unescapePipes(raw: string): string {
	let out = '';
	for (let i = 0; i < raw.length; i++) {
		if (raw[i] === '\\' && raw[i + 1] === '|') {
			out += '|';
			i++;
		} else {
			out += raw[i];
		}
	}
	return out;
}

function formatCellValue(display: string, unpaddedClose: boolean): string {
	const singleLine = display.replace(/\r?\n/g, ' ').trim();
	let out = '';
	let backslashes = 0;
	for (const ch of singleLine) {
		if (ch === '|') {
			out += backslashes % 2 === 0 ? '\\|' : '|';
			backslashes = 0;
		} else {
			out += ch;
			backslashes = ch === '\\' ? backslashes + 1 : 0;
		}
	}
	if (unpaddedClose && backslashes % 2 === 1) out += ' ';
	return out;
}

function ensureOuterPipes(
	line: string,
	indent: string,
	hasLeadingPipe: boolean,
	hasTrailingPipe: boolean,
	col: number,
	cellCount: number,
	isEmpty: boolean,
): string {
	if (!isEmpty) return line;
	let out = line;
	if (col === 0 && !hasLeadingPipe) {
		out = `${indent}| ${out.slice(indent.length)}`;
	}
	if (col === cellCount - 1 && !hasTrailingPipe) {
		out = `${out} |`;
	}
	return out;
}

function padCells(row: ParsedTableRow, target: number, isDelim: boolean): string[] {
	const values = row.cells.slice(0, target).map((c) => c.raw);
	while (values.length < target) values.push(isDelim ? '---' : '');
	return values;
}

function rebuildRow(row: ParsedTableRow, values: readonly string[], visibleCount: number, forceOuter = false): string {
	const needsLeading = forceOuter || row.hasLeadingPipe || values.length === 0 || values[0] === '';
	const lastVisibleIdx = Math.min(values.length, visibleCount) - 1;
	const needsTrailing = forceOuter || row.hasTrailingPipe || values.length === 0 || (lastVisibleIdx >= 0 && values[lastVisibleIdx] === '');
	const body = values.join(' | ');
	const left = needsLeading ? '| ' : '';
	const right = needsTrailing ? ' |' : '';
	return `${row.indent}${left}${body}${right}`;
}

function replaceLine(lines: readonly string[], index: number, next: string): string[] {
	return [...lines.slice(0, index), next, ...lines.slice(index + 1)];
}
