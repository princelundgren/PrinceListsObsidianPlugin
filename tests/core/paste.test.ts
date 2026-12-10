import { describe, expect, test } from 'vitest';
import { extractCopyText, extractMoveBlocks, parsePastedItems, planAppendItems, planInsertMovedItems, planPasteItems } from '../../src/core/paste';

const FRONT = '---\nprincelists: true\n---\n';

describe('extractCopyText', () => {
	test('copies a single item with its indented notes, trimming trailing blank separator lines', () => {
		const text = `${FRONT}- [ ] Buy milk\n    - Oat milk\n\n- [ ] Call dentist\n`;
		const result = extractCopyText(text, 3, { items: [3] });
		expect(result).toEqual({
			text: '- [ ] Buy milk\n    - Oat milk',
			count: 1,
			kind: 'item',
		});
	});

	test('copies multiple items in file order, keeping ticked state and dates', () => {
		const text = `${FRONT}- [x] Done 📅 2026-12-10\n- [ ] Second\n- [ ] Third\n`;
		const result = extractCopyText(text, 3, { items: [5, 3] });
		expect(result).toEqual({
			text: '- [x] Done 📅 2026-12-10\n- [ ] Third',
			count: 2,
			kind: 'item',
		});
	});

	test('copies a single text block', () => {
		const text = `${FRONT}## Section\nA note line\nSecond line\n\n- [ ] Task\n`;
		const result = extractCopyText(text, 3, { text: 4 });
		expect(result).toEqual({
			text: 'A note line\nSecond line',
			count: 1,
			kind: 'text',
		});
	});

	test('returns null when any requested line is not an item', () => {
		const text = `${FRONT}## Section\n- [ ] Task\n`;
		expect(extractCopyText(text, 3, { items: [3, 4] })).toBeNull();
	});
});

describe('parsePastedItems', () => {
	test('keeps task items with notes, ticked state, dates, and tags, normalizing bullet marker to -', () => {
		const blocks = parsePastedItems('* [x] Ship release 📅 2026-12-10 #work\n    Notes here\n- [ ] Follow up', '\n');
		expect(blocks.map((b) => b.map((l) => l.text))).toEqual([
			['- [x] Ship release 📅 2026-12-10 #work', '    Notes here'],
			['- [ ] Follow up'],
		]);
	});

	test('strips block ids and Tasks ids (and internal depends-on) while preserving external depends-on', () => {
		const raw = '- [ ] Parent 🆔 abc123 ^blk1\n    - [ ] Child 🆔 def456 ⛔ abc123,ext999 ^blk2';
		const blocks = parsePastedItems(raw, '\n');
		expect(blocks.map((b) => b.map((l) => l.text))).toEqual([
			['- [ ] Parent', '    - [ ] Child ⛔ ext999'],
		]);
	});

	test('converts plain bullets and numbered list items into unticked items with indented children', () => {
		const raw = '- Milk\n    - Oat\n* Eggs\n1. Bread\n2. Butter';
		const blocks = parsePastedItems(raw, '\n');
		expect(blocks.map((b) => b.map((l) => l.text))).toEqual([
			['- [ ] Milk', '    - Oat'],
			['- [ ] Eggs'],
			['- [ ] Bread'],
			['- [ ] Butter'],
		]);
	});

	test('converts plain paragraph lines into unticked items', () => {
		const blocks = parsePastedItems('Milk\nEggs\n\nBread', '\n');
		expect(blocks.map((b) => b.map((l) => l.text))).toEqual([
			['- [ ] Milk'],
			['- [ ] Eggs'],
			['- [ ] Bread'],
		]);
	});

	test('preserves headings as sections, strips blockquote prefixes, and skips bare thematic breaks', () => {
		const raw = '## Groceries\n---\n> Remember bags\n***';
		const blocks = parsePastedItems(raw, '\n');
		expect(blocks.map((b) => b.map((l) => l.text))).toEqual([
			['## Groceries'],
			['- [ ] Remember bags'],
		]);
	});

	test('wraps top-level fenced code blocks and closes unclosed fences safely', () => {
		const raw = '```ts\nconst x = 1;';
		const blocks = parsePastedItems(raw, '\n');
		expect(blocks.length).toBe(1);
		expect(blocks[0]?.[0]?.text).toBe('- [ ] Code');
		expect(blocks[0]?.slice(1).map((l) => l.text)).toEqual([
			'    ```ts',
			'    const x = 1;',
			'    ```',
		]);
	});

	test('dedents column-indented clipboard text including mixed first-line indent', () => {
		const raw = '    - [ ] Indented item\n        Note line';
		const blocks = parsePastedItems(raw, '\n');
		expect(blocks.map((b) => b.map((l) => l.text))).toEqual([
			['- [ ] Indented item', '    Note line'],
		]);

		const mixed = '    First line\nSecond line';
		const mixedBlocks = parsePastedItems(mixed, '\n');
		expect(mixedBlocks.map((b) => b.map((l) => l.text))).toEqual([
			['- [ ] First line'],
			['- [ ] Second line'],
		]);
	});

	test('returns empty array for blank or separator-only clipboard text', () => {
		expect(parsePastedItems('   \n\t\n---', '\n')).toEqual([]);
	});

	test('wraps top-level GFM tables as a single Table item with indented notes and strips block ids', () => {
		const raw = '| A | B |\n| --- | --- |\n| 1 | 2 |\n^tbl1';
		const blocks = parsePastedItems(raw, '\n');
		expect(blocks.map((b) => b.map((l) => l.text))).toEqual([
			['- [ ] Table', '    | A | B |', '    | --- | --- |', '    | 1 | 2 |'],
		]);
	});

	test('ignores closing fences indented 4+ columns when closing unclosed fenced code blocks', () => {
		const raw = '```md\n    ```';
		const text = `${FRONT}- [ ] Existing\n`;
		const planned = planPasteItems(text, 3, 'first', raw);
		expect(planned).not.toBeNull();
		expect(planned?.next).toBe(`${FRONT}- [ ] Code\n    \`\`\`md\n        \`\`\`\n    \`\`\`\n- [ ] Existing\n`);
	});

	test('normalizes 2-3 space indented opening and closing fences when wrapping top-level fenced code blocks', () => {
		const indentedClose = '```ts\nconst x = 1;\n   ```';
		const text = `${FRONT}- [ ] Existing\n`;
		const plannedClose = planPasteItems(text, 3, 'first', indentedClose);
		expect(plannedClose?.next).toBe(`${FRONT}- [ ] Code\n    \`\`\`ts\n    const x = 1;\n    \`\`\`\n- [ ] Existing\n`);

		const indentedOpen = 'Intro\n  ```ts\n  const x = 1;\n  ```';
		const plannedOpen = planPasteItems(text, 3, 'first', indentedOpen);
		expect(plannedOpen?.next).toBe(`${FRONT}- [ ] Intro\n- [ ] Code\n    \`\`\`ts\n    const x = 1;\n    \`\`\`\n- [ ] Existing\n`);
	});

	test('shifts body indentation when normalizing an indented list item after an unindented block', () => {
		const raw = 'Intro\n\n  - [ ] Task\n      ```ts\n      const x = 1;';
		const text = `${FRONT}- [ ] Existing\n`;
		const planned = planPasteItems(text, 3, 'first', raw);
		expect(planned?.next).toBe(`${FRONT}- [ ] Intro\n- [ ] Task\n    \`\`\`ts\n    const x = 1;\n    \`\`\`\n- [ ] Existing\n`);
	});

	test('normalizes mixed-indent task items and numbered task items to top-level - markers', () => {
		const blocks = parsePastedItems('  - [ ] Indented\n1. [x] Numbered task', '\n');
		expect(blocks.map((b) => b.map((l) => l.text))).toEqual([
			['- [ ] Indented'],
			['- [x] Numbered task'],
		]);
		const text = `${FRONT}- [ ] Existing\n`;
		const planned = planPasteItems(text, 3, { after: 3 }, '  - [ ] Indented\n\nPlain line');
		expect(planned?.next).toBe(`${FRONT}- [ ] Existing\n- [ ] Indented\n- [ ] Plain line\n`);
		const lazy = planPasteItems(text, 3, { after: 3 }, '  - [ ] Indented\nLazy continuation');
		expect(lazy?.inserted).toBe(1);
		expect(lazy?.next).toBe(`${FRONT}- [ ] Existing\n- [ ] Indented\nLazy continuation\n`);
	});

	test('strips block ids and Tasks ids from pasted paragraphs, headings, and blockquotes', () => {
		const raw = 'Buy milk 🆔 abc123 ^blk1\n\n## Section ^h1\n\n> Quoted 🆔 def456 ^q1';
		const blocks = parsePastedItems(raw, '\n');
		expect(blocks.map((b) => b.map((l) => l.text))).toEqual([
			['- [ ] Buy milk'],
			['## Section'],
			['- [ ] Quoted'],
		]);
	});

	test('skips bare empty headings and bare bullets', () => {
		expect(parsePastedItems('#\n##   \n-', '\n')).toEqual([]);
	});

	test('does not treat inline triple-backtick code as an unclosed fence', () => {
		const raw = '- [ ] Document syntax\n    ```foo``` is inline code';
		const blocks = parsePastedItems(raw, '\n');
		expect(blocks.map((b) => b.map((l) => l.text))).toEqual([
			['- [ ] Document syntax', '    ```foo``` is inline code'],
		]);
	});

	test('filters out plain lines and plain bullets that become empty after ID sanitization', () => {
		expect(parsePastedItems('^blk1\n🆔 abc123', '\n')).toEqual([]);
		expect(parsePastedItems('- ^blk1\n- 🆔 abc123', '\n')).toEqual([]);
	});
});

describe('planPasteItems', () => {
	test('pastes after an item and preserves CRLF line endings', () => {
		const text = '---\r\nprincelists: true\r\n---\r\n- [ ] First\r\n- [ ] Second\r\n';
		const planned = planPasteItems(text, 3, { after: 3 }, '- [ ] Pasted\n- [ ] Another');
		expect(planned).not.toBeNull();
		expect(planned?.inserted).toBe(2);
		expect(planned?.firstLine).toBe(4);
		expect(planned?.next).toBe('---\r\nprincelists: true\r\n---\r\n- [ ] First\r\n- [ ] Pasted\r\n- [ ] Another\r\n- [ ] Second\r\n');
	});

	test('pastes into an empty list at first', () => {
		const planned = planPasteItems(FRONT, 3, 'first', 'Milk\nEggs');
		expect(planned?.inserted).toBe(2);
		expect(planned?.firstLine).toBe(3);
		expect(planned?.next).toBe(`${FRONT}- [ ] Milk\n- [ ] Eggs\n`);
	});

	test('pastes first under a heading and at endOf a section', () => {
		const text = `${FRONT}## Work\n- [ ] Existing\n`;
		const under = planPasteItems(text, 3, { firstUnder: 3 }, '- [ ] Top');
		expect(under?.next).toBe(`${FRONT}## Work\n- [ ] Top\n- [ ] Existing\n`);

		const end = planPasteItems(text, 3, { endOf: 3 }, '- [ ] Bottom');
		expect(end?.next).toBe(`${FRONT}## Work\n- [ ] Existing\n- [ ] Bottom\n`);
	});

	test('pastes after a text block without corrupting surrounding blocks', () => {
		const text = `${FRONT}## Section\nIntro paragraph\n\n- [ ] Existing\n`;
		const planned = planPasteItems(text, 3, { afterText: 4 }, '- [ ] Pasted');
		expect(planned).not.toBeNull();
		expect(planned?.next).toContain('Intro paragraph\n\n- [ ] Pasted\n');
	});

	test('pastes a copied section preserving its heading and items', () => {
		const text = `${FRONT}## Existing\n- [ ] Stay\n`;
		const planned = planPasteItems(text, 3, { endOf: 3 }, '## Packing #trip ^h1\n- [x] Passport ^p1\n- [ ] Charger');
		expect(planned).not.toBeNull();
		expect(planned?.headings).toBe(1);
		expect(planned?.inserted).toBe(2);
		expect(planned?.next).toBe(`${FRONT}## Existing\n- [ ] Stay\n\n## Packing #trip\n- [x] Passport\n- [ ] Charger\n`);
	});

	test('normalizes setext headings to ATX, skips bare empty headings, and supports heading-only paste', () => {
		const text = `${FRONT}- [ ] Existing\n`;
		const setext = planPasteItems(text, 3, { after: 3 }, 'Trips ^h1\n===\n');
		expect(setext?.headings).toBe(1);
		expect(setext?.inserted).toBe(0);
		expect(setext?.next).toBe(`${FRONT}- [ ] Existing\n\n# Trips\n`);

		expect(parsePastedItems('##\n## ^h1\n', '\n')).toEqual([]);
	});
});

describe('planAppendItems', () => {
	test('appends verbatim moved item blocks to a destination list preserving block ids', () => {
		const src = `${FRONT}- [ ] Move me ^keep1\n    Note\n- [ ] Stay\n`;
		const blocks = extractMoveBlocks(src, 3, [3]);
		expect(blocks).not.toBeNull();
		const dest = `${FRONT}## Inbox\n- [ ] Existing\n`;
		const planned = planAppendItems(dest, 3, 3, blocks!);
		expect(planned?.inserted).toBe(1);
		expect(planned?.next).toBe(`${FRONT}## Inbox\n- [ ] Existing\n- [ ] Move me ^keep1\n    Note\n`);
	});
});

describe('planInsertMovedItems', () => {
	test('inserts verbatim moved item blocks at exact ItemPlace slots (first, after, firstUnder)', () => {
		const src = `${FRONT}- [x] Done item ^id1\n    Note line\n- [ ] Second\n`;
		const blocks = extractMoveBlocks(src, 3, [3, 5])!;

		// Into an empty list at 'first'.
		const emptyDest = `${FRONT}`;
		const intoEmpty = planInsertMovedItems(emptyDest, 3, 'first', blocks);
		expect(intoEmpty?.inserted).toBe(2);
		expect(intoEmpty?.next).toBe(`${FRONT}- [x] Done item ^id1\n    Note line\n- [ ] Second\n`);

		// After an existing item and firstUnder a heading.
		const dest = `${FRONT}## Section\n- [ ] Existing A\n- [ ] Existing B\n`;
		const afterA = planInsertMovedItems(dest, 3, { after: 4 }, blocks);
		expect(afterA?.next).toBe(`${FRONT}## Section\n- [ ] Existing A\n- [x] Done item ^id1\n    Note line\n- [ ] Second\n- [ ] Existing B\n`);

		const underH = planInsertMovedItems(dest, 3, { firstUnder: 3 }, blocks);
		expect(underH?.next).toBe(`${FRONT}## Section\n- [x] Done item ^id1\n    Note line\n- [ ] Second\n- [ ] Existing A\n- [ ] Existing B\n`);
	});

	test('returns null when itemBlocks is empty or target line is missing', () => {
		const dest = `${FRONT}- [ ] Only\n`;
		expect(planInsertMovedItems(dest, 3, 'first', [])).toBeNull();
		const blocks = extractMoveBlocks(dest, 3, [3])!;
		expect(planInsertMovedItems(dest, 3, { after: 99 }, blocks)).toBeNull();
	});
});
