---
status: live
verified: 2026-12-11
governs: [src/core/table.ts, src/core/format.ts, src/core/format-lines.ts, src/view/notes-table.ts, src/view/notes-table-cell.ts, src/view/notes-table-menu.ts, src/view/notes-table-drag.ts, src/view/notes-blocks.ts, src/view/notes-editor.ts, src/view/notes-keys.ts, src/view/format.ts, src/view/events.ts, src/view/block-card.ts, src/view/list-block.ts, src/view/field-events.ts, src/view/text-menu.ts, src/main.ts, styles.css]
---

# PrinceLists for Obsidian: table editor in the notes

A table in the notes currently switches to raw Markdown as soon as you click into it, pipes and
delimiter row included. That is hard to read and edit, especially on a phone. This design replaces
the on-hold [table cells draft](2026-10-30-table-cells-design.md) and brings an inline table editor
to the notes — in item cards, the list note, and text blocks — matching Obsidian's Live Preview
table experience while using only documented Obsidian and CodeMirror 6 APIs (#213).

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the maintainer decided it on 2026-12-10 (or in #213 / 2026-10-30); **(call)**
means the designer did, and a builder may revisit it. Step one's rules still hold: an edit replaces
only the lines it concerns, nothing is written in the background, only documented Obsidian APIs are
used, CSS uses only Obsidian variables with no `:has()`, and no Obsidian command gets a default
hotkey.

**Keys:** Cmd means Obsidian's `Mod` key (Ctrl on Windows and Linux).

## At a glance

- **Inline rendered table (owner).** A table stays drawn as an HTML `<table>` while you edit it,
  and you type directly into its cells.
- **One inner CodeMirror cell editor (call).** Inactive cells render via `MarkdownRenderer.render`.
  Clicking or tapping a cell mounts a single lightweight CodeMirror 6 `EditorView` in that cell; the
  outer notes `EditorView` remains the single document of record for saving, layout checks, visits,
  and undo history.
- **Platform-aware Enter (owner).** On a phone (`Platform.isPhone`), Enter adds a new row below and
  moves the caret into it. On desktop and tablets (`!Platform.isPhone`), Enter moves down to the
  cell below, adds a row on the last row, and removes an empty last row to exit the table.
  `Shift+Enter` inserts `<br>` inside the cell on every platform.
- **Plus buttons (owner).** `+` buttons on the right edge (add column) and bottom edge (add row)
  grow the table with one tap or click.
- **Handles, menus, and drag-and-drop (owner).** Row handles on the left and column handles along
  the top drag rows or columns to reorder them, and clicking (desktop) or holding/tapping (touch) a
  handle opens an Obsidian `Menu` with add before/after, move, duplicate, delete, and (for columns)
  alignment and A-Z / Z-A sort. Pressing, holding, dragging, or opening the menu on a handle
  highlights its row or column with Obsidian's accent selection tint.
- **Header row rules (owner).** Row 0 (the header row) can be edited, duplicated (creating a new
  body row below it), and have a row added below it, but cannot be dragged or deleted because a GFM
  table always requires a header row.
- **Reachable empty cells (owner).** Every empty cell has at least one line of height (`min-block-size`)
  so fingers and pointers can hit it reliably.
- **Toolbar Table button returns (owner).** The format bar regains its Table button, inserting a
  2×2 table and focusing its first header cell.

## Drawing and widget lifecycle

- **Scope:** applies to every GFM table recognized by `drawnBlocks` in `src/core/drawn-blocks.ts`
  (at the notes' left margin or indented inside a list item), in an open card's notes, the list
  note, and an open text block. `TableWidget` reads the table's raw lines from `state.doc`
  (`state.doc.sliceString(block.from, block.to)`) rather than dedented `block.markdown`, preserving
  any `leadingIndent` on every row.
- **Semantic table markup (call):** the widget renders a wrapper containing:
  - A horizontally scrollable region (`role="region"`, `aria-label="Table"`, `tabindex="0"`,
    `overflow-x: auto`, `max-inline-size: 100%`) so wide tables scroll cleanly without widening the
    card or page.
  - A `<table>` with `<thead>` (`<th scope="col">`) and `<tbody>` (`<td>`), plus column handles
    along the top, row handles along the left (body rows draggable; header row menu-only), a
    right-edge `+` button to add a column, and a bottom-edge `+` button to add a row.
  - Each inactive cell renders `cell.display` via `renderInline` (`src/view/notes.ts`, which uses
    `setText` for plain text and `asInline` + `MarkdownRenderer.render` for Markdown so leading
    `1.` or `#` never render as block elements inside `<td>`), owned by the widget's child
    `Component`, with zero `<p>` margins inside cells **(call)**.
  - Empty cells render a minimum-height block (`min-block-size: calc(1em * var(--line-height-normal))`
    on fine pointers, `44px` on coarse pointers via `@media (pointer: coarse)`) so empty rows never
    collapse.
- **Keeping the widget alive and outer visit intact while editing (call):**
  - While a cell in a table is open, the outer `drawnBlocksField` tracks the active table's span
    through `tr.changes.mapPos` and keeps that table's `TableWidget` mounted even when the outer
    editor's document changes. `TableWidget` applies each column's alignment (`alignments[col]`) on
    `<th>`/`<td>` in both `toDOM` and `updateDOM`. `TableWidget.updateDOM(dom, view)` returns
    `true` and patches changed cells and column alignments in place (comparing the outer cell's
    `display` against `innerText.trim()` for the open cell so in-progress outer spaces are
    preserved while typing, while undo and external edits redraw without tearing down the `<table>`
    or dropping cell focus). `TableWidget.destroy()` cleans up the inner `EditorView` and unloads
    the widget's child `Component` (which owns cell renders and the
    `component.registerDomEvent(dom.doc, 'focusin', ...)` fallback) if undo or an external edit
    removes the entire table.
  - Moving focus from the outer editor into the inner cell fires `blur` on `outerEditor.contentDOM`
    and sets `outerEditor.hasFocus = false`. A `hasNotesFocus(editor)` helper
    (`editor.hasFocus || hasOpenTableCell(editor)`) replaces bare `editor.hasFocus` checks in
    `notes-editor.ts` (`sourceText`, `dispatchTransactions`), `events.ts`, and `block-card.ts`.
    The outer `blur` handler ignores blurs whose `relatedTarget` is inside the editor's own
    `TableWidget` (so clicking a cell in a text block does not destroy the text editor or close the
    visit). When focus moves to another element inside the view/block (outside both the cell and
    the outer editor), the cell controller invokes the outer editor's visit close and sync. When
    focus moves to an Obsidian modal (such as the command palette or Add link's search modal), do
    not tear down a text-block editor; for Add link, capture the open cell's `(row, col, selection)`
    before opening the modal and apply the link, then re-open and focus that cell on modal close.
- **Preventing stuck-open cells and iOS keyboard drops (call):**
  - Prototype testing on iPhone showed two hazards: (1) a cell staying counted as open after losing
    focus, and (2) moving focus to another cell closing the on-screen keyboard if teardown blurred
    before the next cell focused.
  - Mitigation: track open-cell state via a single controller per `TableWidget` backed by both DOM
    `focusout` (checking `relatedTarget` synchronously) and a
    `component.registerDomEvent(dom.doc, 'focusin', ...)` fallback on the widget's child `Component`
    so no external focus change (including in popout windows) can leave a cell stuck open.
  - When transitioning between cells (tap, Tab, Shift+Tab, Arrow, or Enter), **move or update the
    inner editor synchronously before removing or re-rendering the previous cell** (reusing the same
    inner `EditorView` instance and re-parenting its DOM into the target `<th>`/`<td>`, or focusing
    the new editor before unmounting the old one) so iOS WebKit never sees a zero-focus gap.
- **Links and modifiers (owner, 2026-10-30):** clicking a link in a rendered cell opens it as in any
  drawn block. A cell containing only a link is reached by clicking its padding, Tab, or Enter. Shift
  or another modifier selects across the outer editor as usual.

## Core table model and byte-preserving edits (`src/core/table.ts`)

All table parsing and mutations live in pure TypeScript under `src/core/table.ts` with zero Obsidian
or DOM imports and full unit tests written first. Row indices are `0` for the header row and
`1..N` for body rows (row `1` is the first body row, mapping to line index `2` below the delimiter
line `1`).

- **Parsing a table:** given the table's raw lines (`header`, `delimiter`, and 0+ body rows):
  - Splits each row only on unescaped `|` using the exact same `isEscaped = !isEscaped && char === '\\'`
    rule as `cellCount` in `src/core/drawn-blocks.ts` (matching GFM §4.10 and Obsidian's renderer:
    an unescaped `|` inside backticks still splits a cell; `\|` unescapes to `|` in `display`,
    including inside inline code spans).
  - Records each cell's exact byte `[from, to)` span within its row line, `leadingIndent` (from the
    header line), outer pipe presence (`hasLeadingPipe`, `hasTrailingPipe`), and each column's
    alignment (`'none' | 'left' | 'center' | 'right'`) from the delimiter row (`---`, `:---`,
    `:---:`, `---:`).
  - **Short rows:** a row with fewer cells than the header renders empty cells up to the table's
    column count; editing one of those missing cells appends only the needed `| ` separators on that
    row.
  - **Extra cells:** cells past the header's column count are not drawn, and their bytes remain
    untouched when earlier cells in the same row are edited.
- **Cell edit:**
  - Replaces only that cell's text span in its row line; surrounding pipes, padding, and every other
    line in the table keep every byte.
  - Leading and trailing spaces typed at the ends of a cell are trimmed on save (as in the draft
    spec), while internal spaces stay.
  - Typing a literal `|` inside a cell saves as `\|` and displays as `|` in the cell editor. If the
    trimmed text ends with an unescaped `\` in an unpadded cell (which would otherwise write
    `|foo\|bar|` and merge the cells), pad it with a trailing space before the closing pipe
    (`|foo\ |bar|`) so `display` stays `foo\` on re-open.
  - Pasting a line break inside a cell converts newlines to spaces (while `Shift+Enter` inserts
    literal `<br>`).
- **Row mutations:**
  - **Insert row (above/below):** inserts a blank row prefixed with `leadingIndent` and outer pipes
    (`|  |  |`) matching the table's column count. Header row only allows insert below (at row `1`).
  - **Delete row:** removes a body row's line (`row >= 1`). Refused on row `0` (header).
  - **Duplicate row:** copies the row's line and inserts it immediately below. Duplicating row `0`
    inserts the copy as row `1` (first body row, below the delimiter row).
  - **Move row:** moves a body row to a new body index (`fromRow >= 1 && toRow >= 1`, never above
    the delimiter row).
- **Pipe-optional outer-pipe guard:** whenever any mutation leaves cell `0` empty on a row lacking
  a leading pipe, prepend `|` after that row's own leading whitespace (e.g., `|  | b` or
  `  |  | b`); whenever it leaves the last cell empty on a row lacking a trailing pipe, append `|`
  (e.g., `a |  |`). Blank rows added by `insertTableRow` always include outer pipes (`|  |  |`)
  after the header's `leadingIndent`.
- **Column mutations:**
  - **Insert column (left/right):** inserts a new cell in every row and a `---` cell in the
    delimiter row. Short rows are padded up to the insertion index first. Inserting at
    `atCol === colCount` inserts the new blank cell before any extra cells past `colCount` so extra
    cells stay untouched rather than becoming visible as the new column.
  - **Delete column:** removes the column's cell from every row and the delimiter row. If only 1
    column remains, Delete column is disabled in the menu (a GFM table cannot have 0 columns)
    **(call)**. When deleting reduces a table from 2 columns to 1, any row (header, delimiter, or
    body) that has neither a leading nor a trailing pipe gets outer pipes after that row's own
    leading whitespace (`| a |\n| --- |\n| c |`) so the result remains a valid GFM table instead of
    becoming a Setext heading (without double-wrapping rows that already have outer pipes).
  - **Duplicate column:** copies the column's cells (and delimiter alignment) immediately to the
    right.
  - **Move column:** reorders the column across every row and the delimiter row (padding short rows
    up to `Math.max(fromCol, toCol) + 1` when a moved cell exists, and leaving extra cells past
    `colCount` untouched).
  - **Set alignment:** updates only that column's cell in the delimiter row (`---`, `:---`,
    `:---:`, `---:`), preserving other columns' delimiter text.
- **Insert table (`formatSelection`):** inserts a 2×2 table (`|  |  |\n| --- | --- |\n|  |  |`).
  On a blank line it replaces the line in place; mid-line or with a non-empty selection it inserts
  the table on its own block below (separated by blank lines where needed) without erasing the
  surrounding paragraph **(call)**. The view dispatches the insert and an "open cell `(0, 0)`"
  `StateEffect` in the same transaction so `drawnBlocksField` mounts `TableWidget` and focuses cell
  `(0, 0)` immediately without flashing raw Markdown.

## Cell editing, keys, undo, and format bar

- **Single document of record:** the inner editor's `transactionFilter` converts pasted `\r?\n` to
  spaces so the inner cell stays single-line. Every edit goes through `dispatchTransactions`: when
  `editTableCell` produces lines identical to the current outer table (for example, an in-progress
  leading or trailing space), the inner transaction commits locally without an outer dispatch;
  otherwise it dispatches the targeted change to the outer `EditorView` (running
  `EditorState.changeFilter` and `current.save`) and resyncs from the outer document only if that
  outer dispatch was refused. Opening or closing a cell writes nothing. When the outer editor is
  `readOnly` (`lockNotesEditor`), the inner cell editor, `+` buttons, handle menus, and drag
  handles are read-only/disabled too.
- **Showing Markdown in the open cell:** while open, the cell shows its raw inline Markdown (e.g.
  `**bold**`, `[[Note]]`, `<br>`). On close, it renders with `renderInline`.
- **Keyboard navigation:**
  - **Tab / Shift+Tab:** move to the next / previous cell (wrapping across rows). Tab on the very
    last cell adds a new row and focuses its first cell **(call)**; Shift+Tab on `(0, 0)` exits to
    the outer editor line above the table when one exists (staying in the cell if `block.from === 0`,
    without mutating the document or popping into raw Markdown).
  - **Enter (owner):** handled via both `beforeinput` (`insertParagraph` / `insertLineBreak`,
    needed on iOS and iPadOS WebKit where `beforeinput` precedes `keydown`) and `keydown`,
    ignoring `event.isComposing`, deduplicating `beforeinput` + `keydown` for the same key press so
    Enter never fires twice, and tracking `Shift` state so `Shift+Enter` (`insertLineBreak`) still
    inserts `<br>` instead of triggering plain Enter.
    - On a **phone** (`Platform.isPhone`): always inserts a new row immediately below the current
      row (for the header row, as row `1`) and moves the caret into the same column of the new row.
    - On **desktop and tablets** (`!Platform.isPhone`): moves to the same column in the row below.
      On a 0-body-row table (header + delimiter only), Enter always appends row `1` and focuses the
      same column. On the last body row: if the row has any non-empty cell, appends a new row and
      focuses the same column; if the last body row is completely empty, removes that empty row and
      exits to the notes line below the table (when the table is at the end of the notes, leaves an
      empty line below it by clearing the row line rather than deleting its leading newline, so the
      caret lands outside the table's span and the table stays drawn).
  - **Shift+Enter (owner):** inserts `<br>` at the caret inside the cell on every platform.
  - **ArrowUp / ArrowDown:** move to the cell above / below (leaving the table for the outer editor
    line above or below when one exists; staying in the cell if the table is at the very start or
    end of the notes, without mutating the document or popping into raw Markdown).
  - **Backspace in an empty body row:** when the caret is at position 0 of the first cell in an
    entirely empty body row, removes that row and moves focus to the last cell of the row above.
  - **Escape:** closes the open cell, calls `evt.stopPropagation()` (and `field-events.ts` /
    `block-card.ts` guard `evt.defaultPrevented`) so the first Escape never bubbles to close the
    card or text editor, and focuses the card (or list in the list note). A second Escape closes
    the card, as now.
  - **Cmd+A:** selects the open cell's text.
  - **Undo / Redo (Cmd+Z / Cmd+Shift+Z):** delegates to the outer notes editor's history so table
    edits, row/column changes, and surrounding notes share one undo stack. Redraws any cells changed
    by undo; if undo or an external edit removes the open cell's row or column (or the table
    itself), closes the cell without writing and focuses the outer editor.
- **Format bar and right-click text menu:**
  - The format bar stays visible under the notes while a cell is open. Inline formats (Bold, Italic,
    Strikethrough, Underline, Code, Add link, Add external link) and their shortcuts (`Cmd+B`,
    `Cmd+I`, `Cmd+K`) act on the open cell's selection and keep focus in the cell (except Add link's
    search modal, which restores focus on close).
  - Block-only buttons (Task list, Bullet list, Numbered list, Code block, Table) are disabled or
    no-op while inside a table cell **(call)**.
  - Right-click in an open cell on desktop opens the notes' text menu scoped to inline actions
    (`takesLists: false`), keeping Cut, Copy, Paste, and Paste as plain text working inside the
    cell, followed by `Row…`, `Column…`, `Sort by column A-Z`, and `Sort by column Z-A`. Right-click
    on a closed cell opens just those table actions (`Row…` and `Column…` open a second `Menu` via
    documented APIs and highlight that axis until hidden).
- **Raw Markdown escape hatch (owner, 2026-10-30):**
  - Moving onto a table with ArrowUp / ArrowDown from the outer notes editor still enters its raw
    Markdown, as does a selection that enters or crosses the table.
  - A command **Edit table in Markdown** (no default hotkey) switches the open or most recently
    focused table to raw Markdown, usable from the command palette on desktop and mobile in both
    `PrinceListView` and embedded `ListBlock`s. `notes-table.ts` tracks the last-focused table
    controller per `Document` and clears it when focus moves to another element inside the
    view/block, when the card/text editor closes, or on widget/editor destroy — not when focus moves
    to an Obsidian modal such as the command palette.

## Plus buttons, handles, menus, and drag-and-drop

- **Plus buttons (owner):**
  - **Add column (`+`):** vertical strip/button along the right side of the table (`aria-label="Add
    column"`, `plus` Lucide icon). Appends a column to the right and opens its header cell.
  - **Add row (`+`):** horizontal strip/button along the bottom of the table (`aria-label="Add row"`,
    `plus` Lucide icon). Appends a body row at the bottom and opens its first cell.
  - Hidden at rest (`opacity: 0`) on desktop and revealed only when hovering directly over that
    individual `+` button (or on `:focus-visible`); always softly visible (`opacity: 0.85`) on
    coarse pointers (`@media (pointer: coarse)`) so touch users discover them without hover.
- **Row and column handles (owner):**
  - Each column gets a top handle above its `<th>` (`grip-horizontal` icon, `aria-label="Column N
    options"`).
  - Each row gets a left handle beside its `<tr>` (`grip-vertical` icon, `aria-label="Row N
    options"`). Row 0 (header) uses a menu-only handle (no drag cursor, cannot be dragged).
  - On desktop, handles stay hidden (`opacity: 0`) until hovered individually (or focused, pressed,
    dragged, or showing a menu). Pressing, holding, dragging, or opening a menu on a handle marks it
    `.is-active` (`--interactive-accent` fill) and highlights its row or column with the accent
    selection tint until release or menu hide.
  - Compact `24×16` / `16×24` CSS px pills on desktop and `44×44` CSS px on coarse pointers, placed
    in a dedicated handle gutter so hit areas never swallow taps on adjacent `<th>`/`<td>` edges.
    Disabled controls (read-only notes) are hidden.
- **Handle menu (owner):**
  - **Trigger:**
    - Desktop: primary click (without dragging past the 6 px threshold) or right-click on a handle
      opens an Obsidian `Menu` anchored to the handle (`showViewMenu`, passing `handle.doc` to
      `menu.showAtPosition(..., handle.doc)` for popout window support). `mousedown` on handles and
      `+` buttons calls `preventDefault()` so clicking them does not blur an open cell and shift
      layout before `click` fires.
    - Touch (phone & tablet): press-and-hold (350 ms without moving past threshold, swallowing the
      trailing `click` on release so it does not dismiss or reopen the menu) or quick tap on a
      handle opens the `Menu` **(call)**; dragging past the movement threshold reorders the
      row/column. Handles suppress native `contextmenu` and set `user-select: none;
      -webkit-touch-callout: none` on mobile (since `cancelHoldMenu` returns early inside
      `.princelists-notes-codemirror`).
  - **Open-cell transition on handle actions and drags:** before starting a handle drag (once the
    6 px movement threshold is crossed) or running a structural handle-menu mutation (insert, move,
    duplicate, or delete row/column), close any open cell first so `(openRow, openCol)` never
    shifts onto a different row or column. After inserting or duplicating a row/column from a
    handle menu, open the new row's first cell or the new column's header cell (matching the `+`
    buttons); alignment changes leave an open cell in place.
  - **Row menu items (body rows):**
    - `Insert row above` (`arrow-up-from-line` or `plus`)
    - `Insert row below` (`arrow-down-from-line` or `plus`)
    - `Move row up` (disabled on row `1`, the first body row)
    - `Move row down` (disabled on last row)
    - `Duplicate row` (`copy`)
    - Separator
    - `Delete row` (`trash-2`)
  - **Row menu items (header row, row 0 — owner):**
    - `Insert row below`
    - `Duplicate row` (inserts copy as row `1`, the first body row)
    - No move, no insert above, no delete.
  - **Column menu items (owner):**
    - `Insert column left`
    - `Insert column right`
    - `Move column left` (disabled on column 0)
    - `Move column right` (disabled on last column)
    - `Duplicate column`
    - Separator
    - `Align left` (`align-left`, checked when `'left'`; clicking an active alignment resets to `'none'`)
    - `Align center` (`align-center`, checked when `'center'`; clicking an active alignment resets to `'none'`)
    - `Align right` (`align-right`, checked when `'right'`; clicking an active alignment resets to `'none'`)
    - Separator
    - `Sort by column A-Z` (`arrow-up-a-z`, natural case-insensitive sort, empty cells last, disabled with fewer than 2 body rows)
    - `Sort by column Z-A` (`arrow-down-z-a`, natural case-insensitive sort, empty cells last, disabled with fewer than 2 body rows)
    - Separator
    - `Delete column` (`trash-2`, disabled when only 1 column remains)
- **Drag-and-drop handles (owner):**
  - Pointer-event drag (`pointerdown` / `pointermove` / `pointerup` / `pointercancel` with
    `setPointerCapture`) on body-row handles and column handles — works uniformly for desktop mouse,
    tablet pen/mouse/trackpad/touch, and phone touch.
  - Handles set `touch-action: none` so dragging a handle does not trigger page or horizontal table
    scroll, while the cells themselves keep normal scroll behavior.
  - Dragging highlights the source row/column and draws a clear 2 px accent drop line between target
    rows (never above the header/delimiter) or columns; releasing dispatches the single core move
    mutation (one undo step).
  - Pressing `Escape` or `pointercancel` aborts the drag cleanly without mutating the document.

## Devices, accessibility, and styling

- **Desktop (macOS, Windows, Linux):** hover reveals handles and `+` buttons; click handle for menu,
  drag handle to reorder; Enter moves down, Shift+Enter inserts `<br>`, Tab wraps; full keyboard
  navigation.
- **Tablet (iPadOS, Android):** behaves like desktop for Enter (`!Platform.isPhone`); supports mouse,
  trackpad, pen, and touch drag on handles; 44×44 touch targets on coarse pointers; format bar stays
  accessible above the keyboard.
- **Phone (iOS, Android):** Enter inserts a row below and focuses it; handles and `+` buttons stay
  visibly reachable without hover; wide tables scroll horizontally inside `.princelists-table-scroll`
  without clipping or pushing the card wider; empty cells stay at least 44 px tall on touch screens.
- **Screen readers:** semantic `<table>`, `<thead>`, `<th scope="col">`, `<tbody>`, `<td>`;
  scrollable region has `role="region"` and `aria-label="Table"`; every icon-only handle and `+`
  button has a descriptive `aria-label`; menu uses Obsidian's accessible `Menu`.
- **CSS:** uses only Obsidian CSS variables (`--background-primary`, `--background-secondary`,
  `--background-modifier-border`, `--interactive-accent`, `--text-muted`, `--text-normal`, etc.),
  no hard-coded colors, no `:has()`.

## Risks to verify during the build

1. **iOS keyboard continuity:** verify on an iPhone that tapping between cells, pressing Tab, and
   pressing Enter (both adding a row and moving between cells) keep the on-screen keyboard up, and
   that blurring the table always clears the open-cell state.
2. **iOS `beforeinput` & IME composition:** verify Enter on iOS Safari (which fires `beforeinput`
   before `keydown`) and confirm Japanese/CJK IME composition Enter only commits the composition
   without adding a row.
3. **Android Enter & touch drag:** verify the phone Enter rule and handle drag-and-drop on an
   Android emulator without colliding with horizontal table scrolling.
4. **Byte-for-byte fidelity:** editing one cell in a CRLF file or a file without a final newline,
   or in a table with irregular pipe spacing or extra columns, leaves every untouched byte intact.

## What changes in other designs at the build

- `docs/superpowers/specs/2026-10-29-notes-in-one-editor-design.md`: "What shows drawn" / "Big
  blocks", the "What this costs" bullet on drawn blocks showing Markdown, and risk 7 ("a click
  inside a drawn table") note that tables render with the inline table editor rather than showing
  raw Markdown on click.
- `docs/superpowers/specs/2026-10-27-prince-lists-step-2-design.md` and `README.md`: restore the
  Table button in the format bar description and document inline table editing.
