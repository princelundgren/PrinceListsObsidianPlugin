import { describe, expect, test } from 'vitest';
import { followLine } from '../../src/core/follow';
import { inverse } from '../../src/core/history';
import {
	extractSectionLines,
	extractSectionText,
	planAppendSection,
	planSectionDelete,
	planSectionDuplicate,
} from '../../src/core/section-actions';

const FRONT = '---\nprincelists: true\n---\n';
const START = 3;

describe('extractSectionText and extractSectionLines', () => {
	test('extracts a heading with its items, notes, and text blocks verbatim', () => {
		const text = `${FRONT}## Packing #trip\nRemember bags.\n\n- [x] Passport ^p1\n    Check expiry\n- [ ] Charger 🆔 c1\n\n## After\n- [ ] Other\n`;
		expect(extractSectionText(text, START, 3)).toBe(
			'## Packing #trip\nRemember bags.\n\n- [x] Passport ^p1\n    Check expiry\n- [ ] Charger 🆔 c1',
		);
		const lines = extractSectionLines(text, START, 3);
		expect(lines?.map((l) => l.text)).toEqual([
			'## Packing #trip',
			'Remember bags.',
			'',
			'- [x] Passport ^p1',
			'    Check expiry',
			'- [ ] Charger 🆔 c1',
		]);
	});

	test('extracts an empty heading section', () => {
		const text = `${FRONT}## Empty\n\n## Next\n- [ ] Item\n`;
		expect(extractSectionText(text, START, 3)).toBe('## Empty');
	});

	test('preserves CRLF line endings', () => {
		const text = '---\r\nprincelists: true\r\n---\r\n## Trip\r\n- [ ] Tickets\r\n';
		expect(extractSectionText(text, START, 3)).toBe('## Trip\r\n- [ ] Tickets');
	});

	test('returns null when the line is not a heading', () => {
		const text = `${FRONT}## Trip\n- [ ] Tickets\n`;
		expect(extractSectionText(text, START, 4)).toBeNull();
		expect(extractSectionLines(text, START, 99)).toBeNull();
	});
});

describe('planSectionDelete', () => {
	test('deletes a heading and all its items and text blocks', () => {
		const text = `${FRONT}## First\n- [ ] A\n\n## Second\nNote\n\n- [ ] B\n    Indented\n\n## Third\n- [ ] C\n`;
		const planned = planSectionDelete(text, START, 6);
		expect(planned).not.toBeNull();
		expect(planned?.next).toBe(`${FRONT}## First\n- [ ] A\n\n## Third\n- [ ] C\n`);
		// Forward edit maps lines before, inside, and after the deleted section accurately.
		expect(followLine(3, planned!.edit)).toBe(3);
		expect(followLine(6, planned!.edit)).toBeNull();
		expect(followLine(9, planned!.edit)).toBeNull();
		expect(followLine(12, planned!.edit)).toBe(6);
		// Undo via inverse edit maps lines back cleanly.
		const inv = inverse(planned!.edit, planned!.next, text);
		expect(followLine(3, inv)).toBe(3);
		expect(followLine(6, inv)).toBe(12);
	});

	test('deletes the last section without trailing newline and keeps MoveEdit in bounds', () => {
		const text = `${FRONT}## First\n- [ ] A\n\n## Last\n- [ ] B`;
		const planned = planSectionDelete(text, START, 6);
		expect(planned).not.toBeNull();
		expect(planned?.next).toBe(`${FRONT}## First\n- [ ] A`);
		// Line 5 (blank before ## Last) was trimmed by spliceLines, so it must map to null, not 5.
		expect(followLine(4, planned!.edit)).toBe(4);
		expect(followLine(5, planned!.edit)).toBeNull();
		expect(followLine(6, planned!.edit)).toBeNull();
		const inv = inverse(planned!.edit, planned!.next, text);
		expect(followLine(4, inv)).toBe(4);
	});

	test('keeps MoveEdit in bounds when deleting the only section with trailing whitespace and no final newline', () => {
		const text = `${FRONT}## Only\n- [ ] A\n   `;
		const planned = planSectionDelete(text, START, 3);
		expect(planned).not.toBeNull();
		expect(planned?.next).toBe('---\nprincelists: true\n---');
		expect(followLine(2, planned!.edit)).toBe(2);
		expect(followLine(3, planned!.edit)).toBeNull();
		expect(followLine(5, planned!.edit)).toBeNull();
	});

	test('deletes the first section cleanly without leaving a leading blank line', () => {
		const text = `${FRONT}## First\n- [ ] A\n\n## Second\n- [ ] B\n`;
		const planned = planSectionDelete(text, START, 3);
		expect(planned?.next).toBe(`${FRONT}## Second\n- [ ] B\n`);
	});

	test('deletes the last section cleanly without leaving dangling blanks', () => {
		const text = `${FRONT}## First\n- [ ] A\n\n## Last\n- [ ] B\n`;
		const planned = planSectionDelete(text, START, 6);
		expect(planned?.next).toBe(`${FRONT}## First\n- [ ] A\n`);
	});

	test('deletes an empty section', () => {
		const text = `${FRONT}## Empty\n\n## Keep\n- [ ] A\n`;
		const planned = planSectionDelete(text, START, 3);
		expect(planned?.next).toBe(`${FRONT}## Keep\n- [ ] A\n`);
	});

	test('returns null when line is not a heading', () => {
		const text = `${FRONT}## First\n- [ ] A\n`;
		expect(planSectionDelete(text, START, 4)).toBeNull();
	});
});

describe('planSectionDuplicate', () => {
	test('duplicates heading, items unticked, strips block/Tasks ids and intra-section depends-on, keeps external depends-on', () => {
		const text = `${FRONT}## Packing #trip ^h1\nRemember bags ^t1\n\n- [x] Passport ✅ 2026-12-01 🆔 p1 ^i1\n    - [x] Sub check\n    Keep note\n- [ ] Charger ⛔ p1,ext1\n\n## Next\n- [ ] Stay 🆔 ext1\n`;
		const planned = planSectionDuplicate(text, START, 3);
		expect(planned).not.toBeNull();
		expect(planned?.next).toBe(
			`${FRONT}## Packing #trip ^h1\nRemember bags ^t1\n\n- [x] Passport ✅ 2026-12-01 🆔 p1 ^i1\n    - [x] Sub check\n    Keep note\n- [ ] Charger ⛔ p1,ext1\n\n## Packing #trip\nRemember bags\n\n- [ ] Passport\n    - [ ] Sub check\n    Keep note\n- [ ] Charger ⛔ ext1\n\n## Next\n- [ ] Stay 🆔 ext1\n`,
		);
		expect(planned?.headingLine).toBe(11);
		// Inverse edit for Undo maps every newly inserted line to null and shifts lines after back.
		const inv = inverse(planned!.edit, planned!.next, text);
		expect(followLine(3, inv)).toBe(3);
		expect(followLine(11, inv)).toBeNull();
		expect(followLine(15, inv)).toBeNull();
		expect(followLine(19, inv)).toBe(11);
	});

	test('duplicates a setext heading stripping its block id and preserves CRLF', () => {
		const setext = `${FRONT}Packing ^h1\n===\n- [x] Passport\n`;
		const dupSetext = planSectionDuplicate(setext, START, 3);
		expect(dupSetext?.next).toBe(`${FRONT}Packing ^h1\n===\n- [x] Passport\n\nPacking\n===\n- [ ] Passport\n`);

		const crlf = '---\r\nprincelists: true\r\n---\r\n## Trip\r\n- [x] Tickets\r\n';
		const dupCrlf = planSectionDuplicate(crlf, START, 3);
		expect(dupCrlf?.next).toBe('---\r\nprincelists: true\r\n---\r\n## Trip\r\n- [x] Tickets\r\n\r\n## Trip\r\n- [ ] Tickets\r\n');
	});

	test('duplicates a heading with closing hashes and block id', () => {
		const text = `${FRONT}## Packing ## ^h1\n- [ ] Item\n`;
		const planned = planSectionDuplicate(text, START, 3);
		expect(planned?.next).toBe(`${FRONT}## Packing ## ^h1\n- [ ] Item\n\n## Packing ##\n- [ ] Item\n`);
	});

	test('duplicates an empty heading right below itself', () => {
		const text = `${FRONT}## Empty\n\n## Next\n- [ ] A\n`;
		const planned = planSectionDuplicate(text, START, 3);
		expect(planned?.next).toBe(`${FRONT}## Empty\n\n## Empty\n\n## Next\n- [ ] A\n`);
	});

	test('duplicates a section at the end of a file without trailing newline', () => {
		const text = `${FRONT}## Solo\n- [x] Done`;
		const planned = planSectionDuplicate(text, START, 3);
		expect(planned?.next).toBe(`${FRONT}## Solo\n- [x] Done\n\n## Solo\n- [ ] Done`);
	});

	test('returns null when line is not a heading', () => {
		const text = `${FRONT}## Solo\n- [ ] Item\n`;
		expect(planSectionDuplicate(text, START, 4)).toBeNull();
	});
});

describe('planAppendSection', () => {
	test('appends a section verbatim to the end of a destination list', () => {
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n`;
		const section = extractSectionLines(`${FRONT}## Packing\n- [x] Passport ^p1\n    Note\n`, START, 3)!;
		const planned = planAppendSection(dest, START, section);
		expect(planned).not.toBeNull();
		expect(planned?.next).toBe(`${FRONT}## Inbox\n- [ ] Existing\n\n## Packing\n- [x] Passport ^p1\n    Note\n`);
		expect(planned?.headingLine).toBe(6);
	});

	test('appends to an empty list without an extra leading blank line', () => {
		const dest = FRONT;
		const section = extractSectionLines(`${FRONT}## Packing\n- [ ] Passport\n`, START, 3)!;
		const planned = planAppendSection(dest, START, section);
		expect(planned?.next).toBe(`${FRONT}## Packing\n- [ ] Passport\n`);
		expect(planned?.headingLine).toBe(3);
	});

	test('normalizes line endings to match destination list', () => {
		const dest = '---\r\nprincelists: true\r\n---\r\n## Inbox\r\n- [ ] A\r\n';
		const section = extractSectionLines(`${FRONT}## Moved\n- [ ] B\n`, START, 3)!;
		const planned = planAppendSection(dest, START, section);
		expect(planned?.next).toBe('---\r\nprincelists: true\r\n---\r\n## Inbox\r\n- [ ] A\r\n\r\n## Moved\r\n- [ ] B\r\n');
	});

	test('returns null for empty section lines', () => {
		expect(planAppendSection(FRONT, START, [])).toBeNull();
	});
});
