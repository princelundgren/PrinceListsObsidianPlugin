# Table Editor in Notes Implementation Plan

**Goal:** Edit GFM tables inline in the notes (item cards, list note, and text blocks) about as
well as Obsidian's Live Preview: rendered cells you type into, platform-aware Enter, `+` buttons,
row/column handles with menus and drag-and-drop, minimum empty-cell height, and the restored
toolbar Table button (#213).

**Architecture:** Pure TypeScript GFM table parsing and byte-preserving mutations live in
`src/core/table.ts`. In the view, `drawnBlocksField` renders tables through a dedicated
`TableWidget` (`src/view/notes-table.ts`) that builds semantic `<table>` markup, renders inactive
cells with `MarkdownRenderer.render`, and mounts one inner CodeMirror 6 cell editor
(`src/view/notes-table-cell.ts`) whose edits dispatch directly to the outer notes `EditorView`.
Plus buttons, handle menus (`src/view/notes-table-menu.ts`), and pointer-capture drag-and-drop
(`src/view/notes-table-drag.ts`) layer cleanly on top of the same core mutations.

**Tech Stack:** TypeScript, Obsidian plugin API (`MarkdownRenderer`, `Component`, `Menu`,
`Platform`, `setIcon`), CodeMirror 6 (`@codemirror/state`, `@codemirror/view`, `@codemirror/commands`),
vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-table-editor-design.md`

## Global Constraints

- Documented Obsidian APIs only (`obsidian.d.ts`). No private APIs, no monkey-patching, no new
  dependencies.
- `src/core/` has zero Obsidian or DOM imports, never calls `String.prototype.normalize`, and every
  change starts with failing unit tests.
- Never rewrite a list file: every table mutation replaces only the table's lines in the notes
  editor, preserving outer bytes, CRLF/LF line endings, final newline presence, and untouched bytes
  on edited rows (outer pipes, padding, extra cells past table width).
- No `:has()` in `styles.css`; only Obsidian CSS variables; sentence case for all UI strings; no
  default hotkeys on Obsidian commands.
- Keep each source file under ~300 lines; split by responsibility.
- Each task lands as its own standalone pull request: `npm run lint`, `npm run build`, `npm test`,
  and `node scripts/check-docs.mjs` pass.

## Review Focus

- **iOS keyboard & focus continuity:** transitioning between cells must move/focus the inner editor
  before tearing down the previous cell; blurring outside the table must never leave a cell stuck
  open.
- **iOS `beforeinput` & IME:** Enter must handle `beforeinput` (`insertParagraph` / `insertLineBreak`)
  and `keydown`, and never fire while `event.isComposing` is true.
- **Header row invariants:** row 0 cannot be dragged or deleted; duplicating row 0 inserts a body
  row below the delimiter; inserting a row above row 0 is not offered.
- **Byte preservation:** editing cell `(r, c)` leaves all other cells and rows byte-for-byte
  identical, including short rows (padded only when edited) and extra cells past the header width.
- **Touch ergonomics:** 44×44 touch targets on coarse pointers, `touch-action: none` on drag handles
  only so horizontal table scrolling still works on cells.

---

### Task 1: Core table parser, byte-preserving mutations, and insert-table format

**Files:**
- Create: `src/core/table.ts`
- Modify: `src/core/format-lines.ts` (`insertTable`)
- Modify: `src/core/format.ts` (add `'table'` to `Format` union and `formatSelection`)
- Modify: `docs/superpowers/specs/2026-12-10-table-editor-design.md` (set `status: building`, add
  `governs`)
- Test: `tests/core/table.test.ts`, `tests/core/format.test.ts`

**Interfaces:**
- `type TableAlign = 'none' | 'left' | 'center' | 'right'`
- `interface CellSpan { from: number; to: number; raw: string; display: string }`
- `interface ParsedTableRow { indent: string; hasLeadingPipe: boolean; hasTrailingPipe: boolean; cells: readonly CellSpan[] }`
- `interface ParsedTable { lines: readonly string[]; leadingIndent: string; colCount: number; alignments: readonly TableAlign[]; delimiter: ParsedTableRow; rows: readonly ParsedTableRow[] }`
  (row `0` is header; rows `1..N` are body rows, mapping to line indices `0` and `2..N+1`, skipping
  delimiter line `1`; `leadingIndent` comes from the header row for `insertTableRow`, while outer-pipe
  guards use each row's own `indent`, `hasLeadingPipe`, and `hasTrailingPipe`).
- `parseTable(lines: readonly string[]): ParsedTable | null` (splits only on unescaped `|` using
  `isEscaped = !isEscaped && char === '\\'`, matching `drawn-blocks.ts` and GFM §4.10; unescapes
  `\|` → `|` in `display`, including inside inline code spans).
- `editTableCell(lines: readonly string[], row: number, col: number, nextDisplay: string): string[] | null`
  (escapes unescaped `|` to `\|`, pads trailing unescaped `\` in unpadded cells with a trailing
  space so `display` round-trips cleanly, trims outer spaces, turns pasted `\r?\n` into spaces,
  pads short rows only up to `col`, keeps extra cells untouched).
- `insertTableRow(lines: readonly string[], atRow: number): string[] | null` (`atRow >= 1`, inserts
  blank row prefixed with `leadingIndent` at body position).
- `deleteTableRow(lines: readonly string[], row: number): string[] | null` (`row >= 1`, refuses row `0`).
- `duplicateTableRow(lines: readonly string[], row: number): string[] | null` (duplicating row `0`
  inserts as row `1`, the first body row).
- `moveTableRow(lines: readonly string[], fromRow: number, toRow: number): string[] | null`
  (`fromRow >= 1 && toRow >= 1`).
- `insertTableColumn(lines: readonly string[], atCol: number): string[] | null` (inserts before any
  extra cells past `colCount`).
- `deleteTableColumn(lines: readonly string[], col: number): string[] | null` (returns `null` when
  `colCount <= 1`; when reducing from 2 columns to 1, adds outer pipes per row on any row lacking
  both leading and trailing pipes so mixed-pipe tables never become a Setext heading or
  double-wrap).
- `duplicateTableColumn(lines: readonly string[], col: number): string[] | null`
- `moveTableColumn(lines: readonly string[], fromCol: number, toCol: number): string[] | null`
- `setTableAlignment(lines: readonly string[], col: number, align: TableAlign): string[] | null`
- `isTableRowEmpty(table: ParsedTable, row: number): boolean`

**Steps:**
- [ ] Write failing unit tests in `tests/core/table.test.ts` covering:
  - Parsing standard piped tables, pipe-optional outer edges, indented tables (`leadingIndent`),
    escaped `\|` (including inside inline code spans, while unescaped `|` still splits per GFM
    §4.10), short rows, extra cells, and all 4 alignment forms (`---`, `:---`, `:---:`, `---:`).
  - `editTableCell` byte preservation on untouched cells, pipe escaping, trailing `\` guard,
    trimming, newline-to-space, `<br>` preserved verbatim, short-row padding, extra-cell
    preservation, and pipe-optional outer-pipe guard when clearing edge cells (including mixed
    per-row `indent`).
  - Row mutations (insert with `leadingIndent` and outer pipes, delete, duplicate including row `0`
    -> row `1`, move, header-row refusals).
  - Column mutations (insert before extra cells and at edges of pipe-optional tables, delete
    including 1-column refusal and per-row 2-to-1 pipe-optional Setext-heading guard after each
    row's `indent`, duplicate, move including short-row padding and empty edge cells, alignment).
- [ ] Write failing tests in `tests/core/format.test.ts` for `formatSelection(..., 'table')` on a
  blank line, mid-line, and with a non-empty selection.
- [ ] Implement `src/core/table.ts`, `insertTable` in `src/core/format-lines.ts`, and `'table'` in
  `src/core/format.ts`.
- [ ] Run `npm run lint`, `npm run build`, `npm test`, and `node scripts/check-docs.mjs`.

---

### Task 2: Drawn table widget, inline cell editor, keyboard/Enter rules, and toolbar Table button

**Files:**
- Create: `src/view/notes-table.ts` (`TableWidget` with `toDOM`/`updateDOM` applying and
  refreshing `alignments[col]` plus in-place cell patching and `destroy()` cleanup, semantic
  `<table>`, `renderInline` cell rendering, `hasNotesFocus` helper, and raw-Markdown escape command
  helper)
- Create: `src/view/notes-table-cell.ts` (inner CodeMirror 6 cell `EditorView` with
  `transactionFilter` normalizing pasted `\r?\n` to spaces, `dispatchTransactions` committing
  no-op outer-space edits locally and mirroring outer `changeFilter` & `readOnly`, focus/blur
  lifecycle, desktop/tablet/phone Enter with `beforeinput` + `keydown` deduplication and `Shift`
  tracking, 0-body-row Enter, end-of-notes empty-row exit, Shift+Enter `<br>`, Tab/Shift+Tab,
  ArrowUp/ArrowDown, Backspace on empty body row, Escape with `stopPropagation()`, Cmd+A,
  Undo/Redo delegation, inline formatting hooks)
- Modify: `src/view/notes-blocks.ts` (render `kind === 'table'` with `TableWidget` from raw
  `state.doc` lines, map active table span through `tr.changes.mapPos`, keep active table mounted
  while a cell is open, track last-focused table per `Document` surviving modal focus)
- Modify: `src/view/notes-editor.ts` (minimal wiring: ignore outer `blur` into own `TableWidget`,
  use `hasNotesFocus` in `sourceText`/`dispatchTransactions`, expose visit close/sync callback to
  cell controller; keep `notes-editor.ts` near ~300 lines)
- Modify: `src/view/field-events.ts`, `src/view/events.ts`, `src/view/block-card.ts` (use
  `hasNotesFocus`, guard `evt.defaultPrevented` on `Escape`, route format bar to open cell)
- Modify: `src/view/format.ts`, `src/view/notes-keys.ts`, `src/view/text-menu.ts`,
  `src/view/editable-text.ts` (restore Table button in format bar, dispatch insert + open-cell
  `(0, 0)` `StateEffect` in one transaction, route inline format buttons & right-click text menu
  to the open cell, disable block-only buttons while in a cell)
- Modify: `src/main.ts` (register `Edit table in Markdown` command, no default hotkey, targeting
  per-`Document` last-focused table in both `PrinceListView` and embedded `ListBlock`s)
- Modify: `styles.css` (table wrapper scroll region, zero `<p>` margins inside cells, cell layout,
  minimum empty cell height for fine and coarse pointers, open-cell editor styling using Obsidian
  CSS variables only)
- Test: `tests/view/notes-table.test.ts` (`// @vitest-environment jsdom`)

**Steps:**
- [ ] Build `TableWidget` and `notes-table-cell.ts`, ensuring `updateDOM` returns `true` for
  in-place sync (comparing `display` against `innerText.trim()` for the open cell), `destroy()`
  cleans up the inner editor and unloads the widget's child `Component` (owning cell renders and
  `component.registerDomEvent(dom.doc, 'focusin', ...)`), synchronous editor handoff on cell
  transitions, and outer `hasNotesFocus` / visit close wiring (including text blocks).
- [ ] Wire `Platform.isPhone` Enter (insert row below + focus) vs `!Platform.isPhone` Enter (move
  down / append row `1` on 0-body-row table / add on non-empty last row / remove empty last body
  row + exit, clearing the line when at the end of notes so the table stays drawn) and
  `Shift+Enter` (`<br>`), handling both `beforeinput` and `keydown` with deduplication and `Shift`
  tracking and respecting `event.isComposing`.
- [ ] Restore the Table button in `src/view/format.ts` (`icon: 'table'`, `label: 'Table'`) so
  clicking it inserts a 2×2 table and dispatches the open-cell `(0, 0)` `StateEffect` in one
  transaction without flashing raw Markdown.
- [ ] Add jsdom unit tests covering cell open/edit/close, text-block visit preservation on cell
  focus and Obsidian modal focus (Add link and Command Palette), outer `changeFilter` refusal &
  `readOnly`, Enter on phone vs desktop/tablet (including 0-body-row tables and end-of-notes
  empty-row exit), Shift+Enter `<br>`, Tab/Shift+Tab and ArrowUp/ArrowDown at document boundaries,
  Backspace on empty row, Escape not closing the card, undo removing the open cell's row or column,
  format bar routing, and the `Edit table in Markdown` command from modal focus.
- [ ] Run `npm run lint`, `npm run build`, `npm test`, and `node scripts/check-docs.mjs`.
- [ ] Hands-on check on macOS (and Android emulator / iPhone if available) for cell typing, Enter,
  keyboard continuity, and undo.

---

### Task 3: Plus buttons and row/column handle menus

**Files:**
- Create: `src/view/notes-table-menu.ts` (Obsidian `Menu` builders for body row, header row, and
  column handles, including alignment items, header/1-column guards, and `handle.doc` for popout
  windows)
- Modify: `src/view/notes-table.ts` (render right `+` column button, bottom `+` row button, top
  column handles, and left row handles; `mousedown` `preventDefault()` on desktop; mobile
  `contextmenu` suppression and trailing-`click` swallow after 350 ms hold)
- Modify: `styles.css` (plus buttons, dedicated handle gutter/track so 44×44 touch targets never
  overlap cell edges, `user-select: none; -webkit-touch-callout: none` on handles, hover reveal on
  fine pointers)
- Test: `tests/view/notes-table-menu.test.ts` (`// @vitest-environment jsdom`)

**Steps:**
- [ ] Render right-side `+` (Add column) and bottom-side `+` (Add row) buttons with `aria-label`
  and `plus` icon; clicking appends and opens the new header cell / first cell.
- [ ] Render column handles (`grip-horizontal`) and row handles (`grip-vertical`, header row marked
  menu-only).
- [ ] Wire `notes-table-menu.ts` via `showViewMenu` with `menu.showAtPosition(..., handle.doc)`:
  - Body row: Insert row above, Insert row below, Move row up, Move row down, Duplicate row, Delete
    row.
  - Header row: Insert row below, Duplicate row (inserts as row `1`, the first body row).
  - Column: Insert column left, Insert column right, Move column left, Move column right, Duplicate
    column, Align left / center / right (with active checkmark; clicking the active alignment
    resets to `'none'`), Delete column (disabled at 1 col).
- [ ] Add jsdom tests for `+` buttons and every menu action (including header-row and 1-column
  guards, closing an open cell before structural mutations, reopening on insert/duplicate, and
  keeping an open cell in place on alignment changes).
- [ ] Run `npm run lint`, `npm run build`, `npm test`, and `node scripts/check-docs.mjs`.

---

### Task 4: Drag-and-drop row and column handles, live device verification, and docs sync

**Files:**
- Create: `src/view/notes-table-drag.ts` (pointer-capture drag controller for body-row handles and
  column handles, 6 px movement threshold vs 350 ms press-and-hold menu, drop-line indicator,
  Escape / `pointercancel` abort)
- Modify: `src/view/notes-table.ts` (attach delegated pointer drag controller to handles)
- Modify: `styles.css` (`touch-action: none` on draggable handles, source highlight, 2 px accent
  drop indicator line)
- Modify: `docs/superpowers/specs/2026-12-10-table-editor-design.md` (set `status: live`,
  `verified` date, full `governs` list)
- Modify: `docs/superpowers/specs/2026-10-29-notes-in-one-editor-design.md`,
  `docs/superpowers/specs/2026-10-27-prince-lists-step-2-design.md`, `README.md` (update Big
  blocks, "What this costs" table-pipes bullet, risk 7, format bar Table button, and feature list)
- Test: `tests/view/notes-table-drag.test.ts` (`// @vitest-environment jsdom`)

**Steps:**
- [ ] Implement pointer-capture drag-and-drop for body rows (`row >= 1`, never dropping above the
  header/delimiter) and columns (`col >= 0`), cleanly separating drag movement from click/hold menu
  triggers and preserving horizontal scroll on table cells.
- [ ] Add jsdom tests for row drag, column drag, header-row drag refusal, closing an open cell
  before starting a drag, drag threshold vs click menu, and Escape/cancel abort.
- [ ] Update `2026-10-29-notes-in-one-editor-design.md`, `2026-10-27-prince-lists-step-2-design.md`,
  `README.md`, and mark `2026-12-10-table-editor-design.md` `status: live`.
- [ ] Run `npm run lint`, `npm run build`, `npm test`, and `node scripts/check-docs.mjs`.
- [ ] Verify by hand on desktop (macOS) and Android emulator (noting iPhone/Windows/Linux for the
  maintainer if unreachable).
