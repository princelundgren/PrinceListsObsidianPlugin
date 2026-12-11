import { describe, expect, test } from 'vitest';
import {
	deleteTableColumn,
	deleteTableRow,
	duplicateTableColumn,
	duplicateTableRow,
	editTableCell,
	insertTableColumn,
	insertTableRow,
	isTableRowEmpty,
	moveTableColumn,
	moveTableRow,
	parseTable,
	setTableAlignment,
	sortTableByColumn,
} from '../../src/core/table';

describe('parseTable', () => {
	test('parses a standard piped table with alignments and exact cell spans', () => {
		const lines = [
			'| Name | Count | Notes | Right |',
			'| --- | :--- | :---: | ---: |',
			'| Apples | 3 | Fresh | 10 |',
		];
		const table = parseTable(lines);
		expect(table).not.toBeNull();
		expect(table!.colCount).toBe(4);
		expect(table!.leadingIndent).toBe('');
		expect(table!.alignments).toEqual(['none', 'left', 'center', 'right']);
		expect(table!.rows).toHaveLength(2);
		expect(table!.rows[0]!.cells.map((c) => c.display)).toEqual(['Name', 'Count', 'Notes', 'Right']);
		expect(table!.rows[1]!.cells.map((c) => c.display)).toEqual(['Apples', '3', 'Fresh', '10']);
		const apples = table!.rows[1]!.cells[0]!;
		expect(lines[2]!.slice(apples.from, apples.to)).toBe('Apples');
	});

	test('parses pipe-optional tables and mixed-pipe / mixed-indent tables', () => {
		const lines = ['  a | b', '--- | ---', ' | c | d |'];
		const table = parseTable(lines);
		expect(table).not.toBeNull();
		expect(table!.leadingIndent).toBe('  ');
		expect(table!.rows[0]!.indent).toBe('  ');
		expect(table!.rows[0]!.hasLeadingPipe).toBe(false);
		expect(table!.rows[0]!.hasTrailingPipe).toBe(false);
		expect(table!.delimiter.indent).toBe('');
		expect(table!.delimiter.hasLeadingPipe).toBe(false);
		expect(table!.rows[1]!.indent).toBe(' ');
		expect(table!.rows[1]!.hasLeadingPipe).toBe(true);
		expect(table!.rows[1]!.hasTrailingPipe).toBe(true);
	});

	test('handles escaped pipes including inside inline code, and splits on unescaped pipes per GFM 4.10', () => {
		const lines = ['| Expr | Desc |', '| --- | --- |', '| `a\\|b` | x\\|y |'];
		const table = parseTable(lines);
		expect(table).not.toBeNull();
		expect(table!.rows[1]!.cells.map((c) => c.display)).toEqual(['`a|b`', 'x|y']);

		// Unescaped pipe inside backticks still splits per GFM 4.10
		const split = parseTable(['| A | B |', '| --- | --- |', '| `a|b` |']);
		expect(split!.rows[1]!.cells.map((c) => c.display)).toEqual(['`a', 'b`']);
	});

	test('handles 0-body-row tables, short rows, and extra cells', () => {
		const zero = parseTable(['| A | B |', '| --- | --- |']);
		expect(zero).not.toBeNull();
		expect(zero!.rows).toHaveLength(1);

		const ragged = parseTable(['| A | B |', '| --- | --- |', '| only |', '| 1 | 2 | extra |']);
		expect(ragged!.rows[1]!.cells).toHaveLength(1);
		expect(ragged!.rows[2]!.cells).toHaveLength(3);
	});

	test('returns null for non-tables', () => {
		expect(parseTable(['not a table'])).toBeNull();
		expect(parseTable(['| A | B |', '| --- |'])).toBeNull();
		expect(parseTable(['| A |', 'not delimiter'])).toBeNull();
	});
});

describe('editTableCell', () => {
	test('replaces only the target cell span, preserving surrounding bytes and other rows', () => {
		const lines = ['|  A  |   B   |', '| --- | ----- |', '|  1  |   2   |'];
		expect(editTableCell(lines, 1, 0, 'one')).toEqual(['|  A  |   B   |', '| --- | ----- |', '|  one  |   2   |']);
	});

	test('escapes literal pipes, trims outer spaces, converts newlines to spaces, and preserves <br>', () => {
		const lines = ['| A | B |', '| --- | --- |', '| old | stay |'];
		expect(editTableCell(lines, 1, 0, '  x | y\nz<br>w  ')).toEqual(['| A | B |', '| --- | --- |', '| x \\| y z<br>w | stay |']);
	});

	test('pads trailing unescaped backslash in an unpadded cell so it round-trips cleanly', () => {
		const lines = ['|A|B|', '|---|---|', '|foo|bar|'];
		const edited = editTableCell(lines, 1, 0, 'foo\\');
		expect(edited).toEqual(['|A|B|', '|---|---|', '|foo\\ |bar|']);
		const reparsed = parseTable(edited!);
		expect(reparsed!.rows[1]!.cells.map((c) => c.display)).toEqual(['foo\\', 'bar']);
	});

	test('pads short rows only up to the edited column and keeps extra cells untouched', () => {
		const lines = ['| A | B | C |', '| --- | --- | --- |', '| x |', '| 1 | 2 | 3 | extra |'];
		expect(editTableCell(lines, 1, 2, 'z')).toEqual(['| A | B | C |', '| --- | --- | --- |', '| x |  | z |', '| 1 | 2 | 3 | extra |']);
		expect(editTableCell(lines, 2, 0, 'one')).toEqual(['| A | B | C |', '| --- | --- | --- |', '| x |', '| one | 2 | 3 | extra |']);
	});

	test('adds outer pipes after per-row indent when clearing an edge cell on a pipe-optional table', () => {
		const lines = ['  a | b', '  --- | ---', 'c | d'];
		expect(editTableCell(lines, 0, 0, '')).toEqual(['  |  | b', '  --- | ---', 'c | d']);
		expect(editTableCell(lines, 0, 1, '')).toEqual(['  a |  |', '  --- | ---', 'c | d']);
		expect(editTableCell(lines, 1, 0, '')).toEqual(['  a | b', '  --- | ---', '|  | d']);
	});
});

describe('row mutations', () => {
	const base = ['  | A | B |', '  | --- | --- |', '  | 1 | 2 |', '  | 3 | 4 |'];

	test('insertTableRow inserts a blank piped row with header leadingIndent and refuses row 0', () => {
		expect(insertTableRow(base, 0)).toBeNull();
		expect(insertTableRow(base, 1)).toEqual(['  | A | B |', '  | --- | --- |', '  |  |  |', '  | 1 | 2 |', '  | 3 | 4 |']);
		expect(insertTableRow(['a | b', '--- | ---'], 1)).toEqual(['a | b', '--- | ---', '|  |  |']);
	});

	test('deleteTableRow deletes body rows and refuses header row 0', () => {
		expect(deleteTableRow(base, 0)).toBeNull();
		expect(deleteTableRow(base, 1)).toEqual(['  | A | B |', '  | --- | --- |', '  | 3 | 4 |']);
	});

	test('duplicateTableRow copies row 0 as row 1 (first body row) and copies body rows below', () => {
		expect(duplicateTableRow(base, 0)).toEqual(['  | A | B |', '  | --- | --- |', '  | A | B |', '  | 1 | 2 |', '  | 3 | 4 |']);
		expect(duplicateTableRow(base, 1)).toEqual(['  | A | B |', '  | --- | --- |', '  | 1 | 2 |', '  | 1 | 2 |', '  | 3 | 4 |']);
	});

	test('moveTableRow reorders body rows and refuses moving to/from row 0', () => {
		expect(moveTableRow(base, 0, 1)).toBeNull();
		expect(moveTableRow(base, 1, 0)).toBeNull();
		expect(moveTableRow(base, 2, 1)).toEqual(['  | A | B |', '  | --- | --- |', '  | 3 | 4 |', '  | 1 | 2 |']);
	});

	test('isTableRowEmpty checks visible cells only', () => {
		const table = parseTable(['| A | B |', '| --- | --- |', '|  |   | extra |', '| x |  |'])!;
		expect(isTableRowEmpty(table, 0)).toBe(false);
		expect(isTableRowEmpty(table, 1)).toBe(true);
		expect(isTableRowEmpty(table, 2)).toBe(false);
	});
});

describe('column mutations', () => {
	test('insertTableColumn inserts before extra cells and guards pipe-optional edge columns', () => {
		const withExtra = ['| A | B |', '| --- | --- |', '| 1 | 2 | extra |'];
		expect(insertTableColumn(withExtra, 2)).toEqual(['| A | B |  |', '| --- | --- | --- |', '| 1 | 2 |  | extra |']);

		const pipeOpt = ['a | b', '--- | ---', '1 | 2'];
		const left = insertTableColumn(pipeOpt, 0)!;
		expect(parseTable(left)?.colCount).toBe(3);
		expect(parseTable(left)?.rows[0]!.cells.map((c) => c.display)).toEqual(['', 'a', 'b']);

		const right = insertTableColumn(pipeOpt, 2)!;
		expect(parseTable(right)?.colCount).toBe(3);
		expect(parseTable(right)?.rows[0]!.cells.map((c) => c.display)).toEqual(['a', 'b', '']);
	});

	test('deleteTableColumn refuses 1-column tables and guards 2-to-1 mixed-pipe/mixed-indent tables', () => {
		expect(deleteTableColumn(['| A |', '| --- |', '| 1 |'], 0)).toBeNull();

		const mixed = ['  | a | b |', '--- | ---', ' c | d'];
		const next = deleteTableColumn(mixed, 1)!;
		expect(next).toEqual(['  | a |', '| --- |', ' | c |']);
		expect(parseTable(next)?.colCount).toBe(1);

		const leadingOnly = ['| A | B', '| --- | ---', '| 1 | 2'];
		const reduced = deleteTableColumn(leadingOnly, 1)!;
		expect(reduced).toEqual(['| A |', '| --- |', '| 1 |']);
		expect(parseTable(reduced)?.colCount).toBe(1);

		expect(parseTable(['| A | B | ', '| --- | --- |   ', '| 1 | 2 |'])?.colCount).toBe(2);
		expect(parseTable(['|', '| --- |'])).toBeNull();
	});

	test('duplicateTableColumn copies cells and delimiter alignment to the right', () => {
		const lines = ['| A | B |', '| :---: | ---: |', '| 1 | 2 |'];
		expect(duplicateTableColumn(lines, 0)).toEqual(['| A | A | B |', '| :---: | :---: | ---: |', '| 1 | 1 | 2 |']);
	});

	test('moveTableColumn reorders columns, pads short rows when needed, and preserves extra cells', () => {
		const lines = ['| A | B | C |', '| :--- | :---: | ---: |', '| x |', '| 1 | 2 | 3 | extra |'];
		const moved = moveTableColumn(lines, 0, 2)!;
		const parsed = parseTable(moved)!;
		expect(parsed.alignments).toEqual(['center', 'right', 'left']);
		expect(parsed.rows[0]!.cells.map((c) => c.display)).toEqual(['B', 'C', 'A']);
		expect(parsed.rows[1]!.cells.map((c) => c.display)).toEqual(['', '', 'x']);
		expect(parsed.rows[2]!.cells.map((c) => c.display)).toEqual(['2', '3', '1', 'extra']);
	});

	test('setTableAlignment updates only the target column delimiter cell', () => {
		const lines = ['| A | B |', '| --- | ----- |', '| 1 | 2 |'];
		expect(setTableAlignment(lines, 0, 'center')).toEqual(['| A | B |', '| :---: | ----- |', '| 1 | 2 |']);
		expect(setTableAlignment(['| A | B |', '| :---: | ----- |', '| 1 | 2 |'], 0, 'none')).toEqual(['| A | B |', '| --- | ----- |', '| 1 | 2 |']);
	});

	test('deleteTableColumn on a short pipe-optional row keeps a valid pipe row instead of a blank line', () => {
		const lines = ['A | B', '--- | ---', 'onlyA'];
		const after = deleteTableColumn(lines, 0)!;
		expect(after[2]).toBe('|  |');
		const parsed = parseTable(after);
		expect(parsed?.rows).toHaveLength(2);
		expect(parsed?.colCount).toBe(1);
	});

	test('sortTableByColumn sorts body rows A-Z and Z-A naturally, keeps header/delimiter and empty cells last', () => {
		const lines = ['| Item | Qty |', '| --- | ---: |', '| Pear | 10 |', '|  |  |', '| apple | 2 |', '| Banana | 1 |'];
		expect(sortTableByColumn(lines, 0, 'asc')).toEqual([
			'| Item | Qty |',
			'| --- | ---: |',
			'| apple | 2 |',
			'| Banana | 1 |',
			'| Pear | 10 |',
			'|  |  |',
		]);
		expect(sortTableByColumn(lines, 0, 'desc')).toEqual([
			'| Item | Qty |',
			'| --- | ---: |',
			'| Pear | 10 |',
			'| Banana | 1 |',
			'| apple | 2 |',
			'|  |  |',
		]);
		expect(sortTableByColumn(lines, 1, 'asc')).toEqual([
			'| Item | Qty |',
			'| --- | ---: |',
			'| Banana | 1 |',
			'| apple | 2 |',
			'| Pear | 10 |',
			'|  |  |',
		]);

		// Preserves relative order of ties and places short rows with missing cells last
		const ties = ['| K | V |', '| --- | --- |', '| a | second |', '| onlyK |', '| A | first |'];
		expect(sortTableByColumn(ties, 1, 'asc')).toEqual(['| K | V |', '| --- | --- |', '| A | first |', '| a | second |', '| onlyK |']);
		expect(sortTableByColumn(ties, 0, 'asc')).toEqual(['| K | V |', '| --- | --- |', '| a | second |', '| A | first |', '| onlyK |']);
	});
});
