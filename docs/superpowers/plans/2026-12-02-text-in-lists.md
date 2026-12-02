# Text between items Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A paragraph between a list's items becomes a text: drawn formatted, matched by filters,
edited on click, added and deleted from menus, and dragged like an item, while items land on the
side of a text they're dropped on.

**Architecture:** Core gains `TextBlock`s in the list model, beside `untouched`, and a `TextRow` in
the display rows. Item moves treat texts as boundaries inside a section (the spec's approach 1):
within a group of items, today's slot swap; across a text, today's cross-section move. Texts get
their own insert, delete and move edits, all through `replaceRun` and `reorderChecked`, and a third
notes visit, `'text'`, beside a card's notes and the list note. The view draws a text with
`MarkdownRenderer.render`, opens the notes editor on it on click, and drags it through the existing
row drag hosts.

**Tech Stack:** TypeScript, Obsidian's plugin API, CodeMirror 6, commonmark, vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-text-in-lists-design.md`

## Global Constraints

- A text is a top-level CommonMark `paragraph` after the first heading or item, not opened by link
  reference definitions, not a table (a delimiter row with a pipe on any line after its first), not
  only a block ID (`^id`) and not a one-line comment or math (`%% … %%`, `$$ … $$`). Every other
  untouched block stays gray and can't be edited or moved.
- Interface text, verbatim: `New text below`, `New text`, `Delete text`, `Text deleted.`
- An edit replaces only the lines it concerns, keeps the file's line endings and final newline, and
  goes through `replaceRun` or `reorderChecked`, or, for a text's delete and move, which add and drop
  empty lines, their own check that every other block parses as it did; an edit they refuse throws
  `UnsafeEditError` and writes nothing.
- Nothing is written until the user acts; a new text writes nothing until something is typed.
- Documented Obsidian APIs only (`MarkdownRenderer.render`, `Component`, `Menu`); no `:has()`; only
  Obsidian's CSS variables; listeners through `registerDomEvent` or the view's delegated ones.
- `src/core/` has no Obsidian or DOM imports and never calls `String.prototype.normalize`.
- Each task is one pull request: `npm run lint`, `npm run build`, `npm test` and
  `node scripts/check-docs.mjs` pass, and a doc the task makes untrue changes in the same PR.
- A list with no texts behaves exactly as before every task: the existing tests on such lists pass
  unchanged. An existing test whose item move crosses a text changes only in Task 3, as it says.

## Review Focus

- **A text that ends the file without a final newline:** moved, deleted or edited, the file's last
  line keeps having no ending. Tests in Tasks 4 and 5.
- **A CRLF file:** a new text and its empty lines take `\r\n`. Test in Task 4.
- **A text moved directly above a `---` or `===` line:** it would become a setext heading; the edit
  writes an empty line or is refused, never silently turns it into a heading. Test in Task 4.
- **A drag that starts on a link inside a text:** it drags the text; a click without movement
  follows the link and opens no editor. Hands-on check in Tasks 6 and 7.
- **Typing in an open text until Find no longer matches it:** the text stays shown while its editor
  is open, through `RowFilter.keepLine`. Test in Task 1, wired in Task 5.

---

### Task 1: Texts in the model and the filters

**Files:**
- Modify: `src/core/parse.ts` (`TextBlock`, `ListModel.texts`, `textBlockAt`)
- Modify: `src/core/display.ts` (`TextRow`, `visibleSections`, `listStripTags`, `withoutRange`)
- Modify: `src/core/drop.ts` (`ShownRow.kind` gains `'text'`)
- Modify: every switch on `'untouched'` that `grep -rn "'untouched'" src` finds, so a text counts as
  untouched content does: `src/view/select.ts`, `src/core/group-menu.ts`, `src/view/move.ts`
  (`shownRows`), `src/view/render-list.ts` and `src/view/list-block.ts`
- Modify: `docs/superpowers/specs/2026-12-02-text-in-lists-design.md` header to `status: building`,
  `governs` the files this task changes, widened by each later task
- Test: `tests/core/parse.test.ts`, `tests/core/display.test.ts`

**Interfaces:**
- Produces: `interface TextBlock { start: number; end: number }`; `ListModel.texts: TextBlock[]` in
  file order, never also in `untouched`; `textBlockAt(model: ListModel, start: number): TextBlock | undefined`
  (`notes-lines.ts` already has a private `textAt`).
- Produces: `interface TextRow { kind: 'text'; start: number; text: string; tags: string[] }`,
  `tags` from `inlineTags(text)`; `ListRow = ItemRow | UntouchedRow | TextRow`.
- Produces: `RowFilter.keepLine` documented as "the open card's item or the open text's first line".

- [ ] **Step 1: Write the failing parse tests**

```ts
test.each<[string, { start: number; end: number }[], { start: number; end: number }[]]>([
	['## H\nIntro\n\n- [ ] a\n\nSep\n\n- [ ] b\n', [{ start: 1, end: 2 }, { start: 5, end: 6 }], []],
	['- [ ] a\n\n| x |\n| - |\n', [], [{ start: 2, end: 4 }]],
	['Note\n\n- [ ] a\n', [], []], // the list note
	['- [ ] a\nlazy\n', [], []], // the item's lazy line
	['- [ ] a\n\n[x]: /y\nText\n', [], [{ start: 2, end: 3 }, { start: 3, end: 4 }]], // opened by a definition
	['## H\n\n    code\n', [], [{ start: 2, end: 3 }]], // indented code
	['- [ ] a\n\n^list-a\n\n- [ ] b\n', [], [{ start: 2, end: 3 }]], // a block ID
	['- [ ] a\n\n![[pic.png]]\n', [{ start: 2, end: 3 }], []], // an embed
])('%j has texts %j and untouched %j', (text, texts, untouched) => {
	const { model } = list(text);
	expect(model.texts).toEqual(texts);
	expect(model.untouched).toEqual(untouched);
});
```

- [ ] **Step 2: Run `npx vitest run tests/core/parse.test.ts`; expect FAIL** (`texts` undefined)

- [ ] **Step 3: Implement in `parseList`:** a block of type `paragraph` after `firstHeadingOrItem`,
  whose line above is blank or is `covered`'s end, goes to `texts`, unless a line after its first is
  a table's delimiter row (cells of `-` with optional `:`, with a pipe), it is one line of only `^`
  and a block ID (letters, digits and dashes), or it is one `%% … %%` or `$$ … $$` region on one
  line. Otherwise as today. CommonMark reads a table as a paragraph (checked 2026-12-02).

- [ ] **Step 4: Write the failing display tests** in `tests/core/display.test.ts`, on
  `'## H #shop\nIntro\n\n- [ ] a\n\nSep #frozen\n\n- [ ] b ⭐\n'` (the star as the star module writes it):
  - no filter: section 1's rows are `text(1)`, `item(3)`, `text(5)`, `item(7)` in that order
  - `find` `containing('sep')`: rows are `text(5)` only
  - `starredOnly`: rows are `item(7)` only
  - lit `#frozen`: rows are `text(5)` only; lit `#shop`: all four rows (inherited from the heading)
  - lit No tag: no rows, since every row inherits `#shop`; on `'## K\nPlain\n\n- [ ] c #x\n'`,
    lit No tag shows `text(1)` only
  - collapsed heading, no filter: no rows
  - `find` `containing('zzz')` with `keepLine: 5`: rows are `text(5)` only
  - `listStripTags` includes `frozen`

- [ ] **Step 5: Run; expect FAIL.** **Step 6: Implement** `visibleSections` and `listStripTags` so
  texts follow these rules, through `meetsLitTags(carriedTags(row.tags, inherited), lit)` as items
  do, `!starredOnly`, and `find.matches(text)`. Untouched rows keep today's rules. Every view switch
  in the Files list treats `'text'` as it treats `'untouched'`, so the view draws texts gray as today.

- [ ] **Step 7: Run `npm test`, `npm run lint`, `npm run build`; expect PASS.** Update the step one
  design's "Content the plugin leaves alone" to say that paragraphs between items are texts, filtered
  as the text design says, and the filtering by tag, find highlight and inherited tags designs where
  they say only items match. **Commit:** `Read paragraphs between items as texts that filters match`

### Task 2: Draw texts formatted

**Files:**
- Modify: `src/view/render-list.ts` (`TEXT_CLASS`, `buildText`)
- Modify: `src/view/move.ts` (`shownRows` reads `TEXT_CLASS` as `'text'`)
- Modify: `src/view/list-find.ts` (texts take Find's ranges as titles do)
- Modify: `styles.css`
- Test: `tests/view/render-text.test.ts` (jsdom, `vi.mock('obsidian')` as other view tests do)

**Interfaces:**
- Consumes: `TextRow` (Task 1).
- Produces: `export const TEXT_CLASS = 'princelists-text'`;
  `buildText(host: RowHost, sourcePath: string, row: TextRow, blocks: Map<HTMLElement, Component>): HTMLElement`,
  a `div` with `TEXT_CLASS` and `LINE_ATTR` set to `row.start`, its `Component` recorded in `blocks`
  as `buildRow` records an item's.

- [ ] **Step 1: Write the failing test:** rendering a list whose section holds `text(1)` draws one
  element with class `princelists-text` and `data` line `1`, calls the mocked
  `MarkdownRenderer.render` with `'Intro'`, and draws no `princelists-untouched` element for it.
  A second test: with Find on `intro`, the drawn text's rendered `Intro` gets a highlight range once
  its render resolves, as a rendered title's does in the find highlight tests.
- [ ] **Step 2: Run; expect FAIL.** **Step 3: Implement** `buildText`; a redraw reuses a drawn text
  whose text is unchanged, setting its new line, as `takeRow` reuses rows.
- [ ] **Step 4: Style** `.princelists-text`: `color: var(--text-normal)`, its left edge at an item
  title's left edge (the checkbox column's width as padding), the paragraph's own margins zeroed.
  Hands-on: in a demo vault copy, a section with a heading's text and a separator lines up with the
  titles in light and dark themes.
- [ ] **Step 5: Run `npm test`, `npm run lint`, `npm run build`; PASS. Commit:** `Draw texts
  between items formatted`

### Task 3: Items land on their side of a text

**Files:**
- Modify: `src/core/list-actions.ts` (`ItemPlace`, `moveTarget`, `planItemInsert`)
- Modify: `src/core/edit-items.ts` (`MoveTarget`, `moveItemWithLineMap`, `insertItem` at a text)
- Modify: `src/core/drop.ts` (`dropAbove`, `moveFromDrawn`)
- Modify: `src/core/group-actions.ts` (`landingOf`, `stillPlaceFrom`, `placeNow`: `GroupPlace`
  includes `ItemPlace`, so the new places reach them)
- Modify: `src/view/add-button.ts` (`followPlace`) and any other `ItemPlace` switch `npm run build`
  reports
- Test: `tests/core/move-item.test.ts`, `tests/core/drop.test.ts`, `tests/core/list-actions.test.ts`,
  `tests/core/group-actions.test.ts`

**Interfaces:**
- Produces: `ItemPlace = { after: number } | { firstUnder: number } | 'first' | { afterText: number } | { beforeText: number }`;
  `MoveTarget = { after: ItemBlock } | { firstIn: Section } | { afterText: TextBlock } | { beforeText: TextBlock }`.
  `afterText` lands at the first non-blank line after the text; `beforeText` at the first of the
  empty lines above the text, or its start when it has none.

- [ ] **Step 1: Write the failing move tests.** The `move` helper's item number and `{ after }` stay
  item indexes, as today; `{ afterText }` and `{ beforeText }` take the text's first line, which
  the helper looks up with `textBlockAt`:

```ts
const T = '- [ ] a\n- [ ] b\n\nSep\n\n- [ ] c\n- [ ] d\n';
test.each<[string, number, Target, string]>([
	[T, 3, { after: 1 }, '- [ ] a\n- [ ] b\n- [ ] d\n\nSep\n\n- [ ] c\n'],
	[T, 0, { afterText: 3 }, '- [ ] b\n\nSep\n\n- [ ] a\n- [ ] c\n- [ ] d\n'],
	[T, 2, { after: 3 }, '- [ ] a\n- [ ] b\n\nSep\n\n- [ ] d\n- [ ] c\n'], // within a group: as today
	['## H\nIntro\n\n- [ ] a\n', 0, { beforeText: 1 }, '## H\n- [ ] a\n\nIntro\n'],
])('%j, moving item %i to %j', (text, n, to, expected) => expect(move(text, n, to)).toBe(expected));
```

- [ ] **Step 2: Run; expect FAIL.** **Step 3: Implement:** in `moveItemWithLineMap`, the item and its
  target in the same section and between the same texts keep `reorderInSection`; any other move goes
  through `moveAcross` at the target's line. A move within one section never moves the item's gap to
  the section's end. In the `beforeText` case, `reorderChecked` alone on the order `[0, 3, 1, 2]`
  gives `'## H\n- [ ] a\n\nIntro\n\n'` (checked 2026-12-02): the empty line that sat above the item
  is left at the end, so the move must drop it.

  Two existing tests in `tests/core/move-item.test.ts` move an item across a text, so their
  expected strings change: "writes an empty line at each boundary inside a block that changed"
  (`twice`, item 0 crosses the first `Text`) and "repeats the pass when an empty line uncovers
  another join" (`2. [ ] d` crosses `Text`). Keep what each pins: move the item within its group
  if that still shows the same empty-line behavior, else take the new result once it keeps every
  block parsing as before and the item on the dropped side. Another existing test that fails is
  treated the same way only if its move crosses a text; otherwise it's a bug. The PR names each
  changed test and why.
- [ ] **Step 4: Write the failing drop tests,** with `text(line)` beside `item` and `heading`:
  - shown `[item(0), item(1), text(3), item(5), item(6)]`: `dropAt(shown, 6, upper(3))` is
    `{ place: { after: 1 }, line: 1, above: false }`; `dropAt(shown, 0, lower(3))` is
    `{ place: { afterText: 3 }, line: 3, above: false }`
  - shown `[heading(0), text(1), item(3)]`: `dropAt(shown, 3, lower(0))` is
    `{ place: { beforeText: 1 }, line: 0, above: false }`
  - shown `[heading(0), text(1), text(3)]`: `newItemDropAt(shown, lower(1))` is
    `{ place: { afterText: 1 }, line: 1, above: false }`
  - `moveFromDrawn` maps an `afterText` or `beforeText` place straight to the text's line now,
    keeping its kind (it doesn't go through `dropAbove`, which would turn `beforeText` into
    `afterText`), and returns null when that line is gone
  - `groupDropAt` with two selected items over `lower(3)` in the first shown list gives
    `{ afterText: 3 }`, as a single item's drop does
- [ ] **Step 5b: Write the failing group tests** on `'## H\n- [ ] a\n- [ ] b\n\nSep\n\n- [ ] c\n- [ ] d\n'`,
  asserting the parsed result's item titles in order and its text's line:
  - a and b selected, dropped `{ afterText: 4 }`: `Sep` under the heading after the empty line that
    stays above it, items `a, b, c, d`
  - c and d selected, dropped `{ beforeText: 4 }`: `Sep` below `d`, items `a, b, c, d`
  - c and d selected, dropped `{ after: c's line }`: the file is unchanged, since `stillPlaceFrom`
    stops at `Sep` and lands `{ afterText: 4 }`, never `{ after: b }`
  `landingOf` resolves the new places in the text's section; `stillPlaceFrom` walking up stops at a
  text between it and the nearest still item; `placeNow` follows both kinds through `now`.
- [ ] **Step 5: Run; FAIL. Step 6: Implement** `dropAbove`: the nearest shown row above the gap
  that is an item gives `after`, a text `afterText`; a heading gives `beforeText` when the first
  row at or after the gap that isn't untouched is a text, else `firstUnder`.
- [ ] **Step 7:** a `planItemInsert` test: `afterText` and `beforeText` places insert the empty
  item there, with the empty line the safety check needs. Implement.
- [ ] **Step 8: Run all checks; PASS.** Update step one's design, "Dragging", for texts.
  **Commit:** `Land a dropped item on its side of a text`

### Task 4: Insert, delete and move a text

**Files:**
- Create: `src/core/edit-texts.ts`, `src/core/text-actions.ts`
- Modify: `src/core/drop.ts` (`textDropAt`)
- Test: `tests/core/edit-texts.test.ts`, `tests/core/drop.test.ts`

**Interfaces:**
- Produces: `type TextPlace = { afterItem: number } | { afterText: number } | { underHeading: number }`.
  `underHeading` goes on the line after the heading's block (a setext heading's underline included).
- Produces in `text-actions.ts`, each null when its line or place is gone, throwing
  `UnsafeEditError` as the edits do:
  `planTextInsert(text: string, contentStart: number, place: TextPlace, paragraph: readonly string[]): PlannedInsert | null`
  (`line` is the text's first line); `planTextDelete(text: string, contentStart: number, start: number): PlannedDelete | null`;
  `planTextMove(text: string, contentStart: number, start: number, place: TextPlace): PlannedMove | null`.
- Produces in `drop.ts`: `textDropAt(shown: readonly ShownRow[], dragged: number, over: { line: number; below: boolean }): { place: TextPlace; line: number; above: boolean } | null`,
  null where the text would stay or the gap is above the first item before any heading.

- [ ] **Step 1: Write the failing tests** (file text → result):
  - insert `{ afterItem: 0 }`, `['Sep']`, in `'- [ ] a\n- [ ] b\n'` → `'- [ ] a\n\nSep\n\n- [ ] b\n'`
  - insert `{ afterItem: 1 }` in `'- [ ] a\n- [ ] b'` (no final newline) → `'- [ ] a\n- [ ] b\n\nSep'`
  - insert `{ underHeading: 0 }` in `'## H\n- [ ] a\n'` → `'## H\n\nSep\n\n- [ ] a\n'`
  - insert in a CRLF file: every new line ends `\r\n`
  - delete `3` in `'- [ ] a\n\nSep\n\n- [ ] b\n'` → `'- [ ] a\n- [ ] b\n'`
  - delete `2` in `'## H\n\nIntro\n\n- [ ] a\n'` → `'## H\n- [ ] a\n'`
  - delete the last text in `'- [ ] a\n\nSep'` → `'- [ ] a'`
  - move `3` to `{ afterItem: 6 }` in `'- [ ] a\n- [ ] b\n\nSep\n\n- [ ] c\n- [ ] d\n'` →
    `'- [ ] a\n- [ ] b\n- [ ] c\n- [ ] d\n\nSep\n'`
  - move a text to directly above a `---` thematic break: the result still parses the break and the
    paragraph as before, or the move throws `UnsafeEditError`
  - `textDropAt` on `[item(0), text(2), item(4)]`: dragging 2 below 4 gives `{ afterItem: 4 }`;
    dragging 2 above 0 gives null
- [ ] **Step 2: Run; FAIL. Step 3: Implement** in `edit-texts.ts`: `insertText` writes the
  paragraph with an empty line above and below (none below at the file's end); `deleteText` removes
  it with the empty lines around it, keeping one beside another text or where the neighbors need it;
  `moveText` is a delete then an insert, checked as one edit against the blocks before. Both give a
  line map for `moveEdit`, since a delete's lines start at the empty line above the text. `text-actions.ts` parses and plans, as `list-actions.ts` does.
- [ ] **Step 4: Run all checks; PASS. Commit:** `Add, delete and move texts in a list file`

### Task 5: Edit a text in the notes editor

**Files:**
- Create: `src/core/text-lines.ts` (`saveTextLines`), `src/view/text-editor.ts`
- Modify: `src/core/notes-lines.ts`, `src/core/notes-visit.ts`, `src/core/edit-texts.ts`,
  `src/core/editing.ts`, `src/view/notes-source.ts`, `src/view/notes-drawing.ts`, `src/view/events.ts`,
  `src/view/render-list.ts`, `src/view/redraw.ts`, `src/view/list-view.ts`, `src/view/list-clear.ts`,
  `styles.css`
- Test: `tests/core/text-lines.test.ts`, `tests/core/editing.test.ts`, `tests/view/text-source.test.ts`,
  `tests/view/render-text.test.ts`, `tests/styles.test.ts`

**Interfaces:**
- Consumes: `TextBlock`, `textBlockAt` (Task 1); `deleteText` (Task 4).
- Produces: `NotesVisit.notes: 'item' | 'listNote' | 'text'`; `openTextVisit(text: TextBlock): NotesVisit`;
  `saveTextLines(lines: readonly Line[], model: ListModel, span: NotesSpan, change: NotesChange): { lines: Line[]; span: NotesSpan; from: number }`.
  Emptying the span removes the paragraph's lines and keeps the empty lines around it; `closeText`
  on an empty span deletes those through `deleteText`'s rule, as part of the same visit.
- Produces on `ListEditing`: `openText(start: number): string | null`,
  `saveText(change: NotesChange): TypedText`, with `staysText` false while the saved lines don't read
  as one text, for the warning; `closeText(): OwnEdit | null`, the delete's edit for the view to save;
  `textRange(): LineRange | null`.
- Produces: `textSource(view: PrinceListView, at: TrackedLine): NotesSource` with `kind: 'text'`;
  `openTextEditor(view: PrinceListView, textEl: HTMLElement): void`, which closes an open card and
  any open text's editor first and puts the caret at the end.

- [ ] **Step 1: Write the failing core tests:**
  - a change in `'- [ ] a\n\nSep\n\n- [ ] b\n'`'s text to `'Frozen'` gives `'- [ ] a\n\nFrozen\n\n- [ ] b\n'`
  - emptying it gives `'- [ ] a\n\n\n- [ ] b\n'`, then typing `'X'` gives `'- [ ] a\n\nX\n\n- [ ] b\n'`;
    emptying it and calling `closeText` gives `'- [ ] a\n- [ ] b\n'`
  - typing `'- [ ] c'` saves the line, with `staysText` false, so the warning shows
  - typing a line `` ``` `` throws `UnsafeEditError` and leaves the file as it was: a text gets no
    unclosed-block exception (spec, "No unclosed block")
  - a text at the file's end with no final newline keeps none after a change
  - `ListEditing`: after `openText(2)`, an outside change that removes line 2's paragraph makes
    `textRange()` null; undo outside the editor takes the visit back as one step
- [ ] **Step 2: Run; FAIL. Step 3: Implement** `saveTextLines` beside `saveListNoteLines`, with the
  warning while the model has no one text on the saved lines, and through `replaceRun`
  directly, without `replaceListNoteRun`'s unclosed-block exception; the visit, editing and
  source pieces as the list note's.
- [ ] **Step 4:** In `events.ts`, a click on a `TEXT_CLASS` element, not on a link, calls
  `openTextEditor`; the editor replaces the drawn text in place, and the drawn text comes back when
  it closes. `rowFilter` passes the open text's start as `keepLine`.
- [ ] **Step 5: Run all checks; PASS.** Hands-on in a demo vault copy: click a text, type, click
  away; Cmd+Z undoes it; a click on a link in a text follows it. Update the notes design for the
  third kind. **Commit:** `Edit a text in place with the notes editor`

### Task 6: New text, Delete text

**Files:**
- Modify: `src/view/menus.ts` (`New text below` beside `New item below`; a text's menu with
  `Delete text`), `src/view/section-menus.ts` (`New text` beside `New item`),
  `src/view/selection-menu.ts` (`New text below` beside `New item below`), `src/view/delete.ts`
- Modify: `src/core/editing.ts` (a new text waiting for its first save), `src/core/text-actions.ts`,
  `src/core/group-menu.ts` (`newText`, and `PlacesBelow.text`)
- Modify: `src/view/text-editor.ts` (`openNewText`), `src/view/notes-source.ts`,
  `src/view/notes-editor.ts` (the placeholder "Text")
- Test: `tests/core/editing.test.ts`, `tests/core/group-menu.test.ts`, `tests/view/text-menus.test.ts`,
  `tests/view/new-text.test.ts`

**Interfaces:**
- Consumes: `planTextInsert`, `planTextDelete` (Task 4); `openTextEditor`, `textSource` (Task 5).
- Produces on `ListEditing`: `openNewText(place: TextPlace): TrackedLine | null`, the text's first
  line, null until its first save; `newTextLine(): number | null`, the line it goes before while it
  waits; `saveText` writes the first save through `planTextInsert`, refusing spaces and empty lines
  alone without a notice, and goes on as a visit to the new text; `closeText` before then writes nothing.
- Produces: `openNewText(view: PrinceListView, place: TextPlace): void` draws an empty text's editor at
  the place; `textSource(view, at)` serves it while `at.line` is null.
  `deleteTextAt(view: PrinceListView, start: number): void` deletes with `offerUndo` and `Text deleted.`

- [ ] **Step 1: Write the failing tests:** an item's menu has `New text below` right after
  `New item below`; a heading's menu has `New text` right after `New item`; a right-click on a text
  shows `Delete text`; `Delete text` writes `planTextDelete`'s `next` and offers Undo with
  `Text deleted.`; `openNewText` then closing with nothing typed writes nothing.
- [ ] **Step 2: Run; FAIL. Step 3: Implement.**
- [ ] **Step 4: Run all checks; PASS.** Hands-on on desktop and the Android emulator: New text below,
  type, close; New text under a heading; Delete text, then Undo. **Commit:** `Add and delete texts
  from the menus`

### Task 7: Drag a text

**Files:**
- Modify: `src/view/drag-mouse.ts`, `src/view/drag-touch.ts` (a `TEXT_CLASS` row starts a drag),
  `src/view/move.ts` (`aimDrop` and the write for a text), `src/view/render-list.ts` (a drawn text is
  `draggable`), `styles.css` and `src/view/menus.ts` (a hold on a text selects no word and opens no
  menu, as on a row)
- Modify: `README.md` (Full feature list), `docs/superpowers/specs/2026-12-02-text-in-lists-design.md`
  (`status: live`, `governs` the files the tasks changed, `verified` today)
- Test: `tests/view/move.test.ts`, `tests/view/render-text.test.ts`, `tests/styles.test.ts`,
  `tests/view/text-menus.test.ts`, `tests/view/drag-mouse.test.ts`

**Interfaces:**
- Consumes: `textDropAt`, `planTextMove` (Task 4); `TEXT_CLASS` (Task 2).
- Produces: `RowDrop` gains `{ text: { place: TextPlace; line: number; above: boolean } }`.

- [ ] **Step 1: Write the failing test:** `aimCarried` with a dragged `text` row returns
  `textDropAt`'s drop, and writing it calls `planTextMove` with the place.
- [ ] **Step 2: Run; FAIL. Step 3: Implement:** a press and move on a text drags it, mouse and
  touch, with the same drop line; a press without movement stays a click (Task 5's editor).
- [ ] **Step 4: Run all checks; PASS.** Hands-on on desktop and the Android emulator: drag a
  separator between items, under a heading, to another section; drag starting on a link; drop an
  item on each side of a text. Reconcile the spec with the code and set it `live`. **Commit:**
  `Drag texts like items`
