---
status: live
verified: 2026-12-06
governs: [src/view/**, src/core/**, styles.css]
---

# PrinceLists for Obsidian: keyboard navigation in the list view

Without a pointer, a list's items, headings and text blocks cannot take focus, so you cannot move
through a list with the arrow keys, open a card or text editor, reach a row's menu on macOS, or
reorder and act on rows from the keyboard (#125). This design adds roving keyboard navigation and
row shortcuts to the list view **(owner, 2026-12-06)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the owner decided it on 2026-12-06; **(call)** means the designer did, and a
builder may revisit it. Step one's rules still hold: only documented Obsidian APIs, Obsidian's CSS
variables, no `:has()`, and no default hotkeys on Obsidian commands.

## At a glance

- **List view first (owner).** This design covers the list view (`PrinceListView`). The Schedule
  view and embedded `princelists` blocks follow in separate designs.
- **Full keyboard workflow, Scope B (owner).** Roving focus across shown items, headings and text
  blocks; `ArrowUp` / `ArrowDown` / `Home` / `End` to move; `Enter` to open or edit; `Space` to
  tick or collapse; `Shift+F10` / `ContextMenu` for row menus; `Cmd+A` to select all; `Alt+ArrowUp`
  / `Alt+ArrowDown` to reorder; `Backspace` / `Delete` to delete; and `Cmd+D` to duplicate
  **(call)**.
- **Focus returns where you left off (call).** Closing a card, text editor, heading rename or menu
  restores focus to its row, and moving, ticking or deleting keeps focus in the list instead of
  dropping it to the page.

## Focus model

- **Roving `tabindex` on shown rows (call).** Every shown item row (`.princelists-item`), heading
  (`.princelists-heading`) and text block (`.princelists-text`) is focusable. Exactly one active
  row holds `tabindex="0"`, and every other shown row holds `tabindex="-1"`, so the list is a
  single Tab stop instead of one stop per row.
  - Initially, the first shown row holds `tabindex="0"`.
  - Moving focus with arrow keys, clicking a row, or restoring focus after an edit updates which
    row holds `tabindex="0"`.
  - If the active row disappears (filtered out, archived, deleted or collapsed under a heading),
    `tabindex="0"` moves to the next shown row, or the previous one if it was last.
- **Inner controls do not add per-row Tab stops (call).**
  - A closed item's checkbox (`<input type="checkbox">`) and a heading's collapse `<button>` keep
    `tabindex="-1"`. Mouse clicks, taps and screen-reader virtual cursors still reach them, and
    `Space` on the focused row toggles them.
  - Inline links (`<a>`) inside inactive rows keep `tabindex="-1"`; links inside the currently
    active row stay Tab-reachable (`tabindex="0"` or default), so pressing Tab from a focused row
    visits its links and then leaves the list (for example, to the floating `+`).
- **Focus ring (call).** Focused rows show a subtle `:focus-visible` outline (`2px solid
  var(--interactive-accent)`, `outline-offset: -2px`, rounded to the row's radius) so keyboard
  focus is unmistakable without drawing a ring on mouse clicks. The existing rule against focus
  rings on text fields stays untouched.
- **Scrolling into view (call).** Moving focus to a row calls `scrollIntoView({ block: 'nearest' })`
  with `scroll-margin-bottom: calc(var(--view-bottom-spacing, 0px) + var(--princelists-status-bar-room, 0px))`
  so the focused row never hides behind desktop's status bar, mobile's navigation bar or the
  selection bar.

## Key map

All keys below are active only while the list view has focus, the note is a list, and focus is not
inside a text field, an open card's editor, a text editor, a popover (date, repeat, tags), an open
menu, or an embedded `princelists` block inside a card's notes.

### Moving and selecting

| Key | Behavior |
|---|---|
| `ArrowDown` / `ArrowUp` | Move focus to the next / previous shown row (item, heading or text block). Clears any multi-row selection and sets the selection anchor to the newly focused row (when it is an item or heading). If focus is on the list container (`.princelists-scroll`) with no focused row, `ArrowDown` focuses the anchor (if shown) or the first shown row, and `ArrowUp` focuses the anchor (if shown) or the last shown row **(call)**. |
| `Home` / `End` | Jump focus to the first / last shown row, clearing multi-row selection and updating the anchor **(call)**. |
| `Shift+ArrowDown` / `Shift+ArrowUp` | Existing behavior in [selecting several rows](2026-11-07-select-several-design.md): extends the selection from the anchor. Now also scrolls the newly reached end row into view and moves roving `tabindex="0"` to it **(call)**. |
| `Mod+A` | Selects all shown selectable rows (items and headings, matching `selectableLines`). Opens the selection bar as any multi-selection does. Inside any text field or editor, `Mod+A` keeps native select-all text **(call)**. |
| `Escape` | Existing behavior: clears multi-row selection (and returns focus to the anchor row if shown), or closes an open card, text editor, heading rename, popover or menu. |

### Opening, editing, ticking and menus

| Key | On an item | On a heading | On a text block | While selecting (2+ rows) |
|---|---|---|---|---|
| `Enter` | Opens the item's card and focuses its title field (including on a tablet or phone with a hardware keyboard) **(owner)**. | Opens inline heading rename **(call)**. | Opens the inline text editor **(call)**. | No-op (avoids ambiguity) **(call)**. |
| `Space` | Ticks or unticks the item (`queueTick`) **(call)**. | Toggles collapse on the section, keeping focus on the heading **(call)**. | No-op (prevents page scroll) **(call)**. | Ticks all selected items if any is unticked, otherwise unticks all (matching the selection bar and #377) **(call)**. |
| `ArrowLeft` / `ArrowRight` | No-op. | `ArrowLeft` collapses an expanded heading; `ArrowRight` expands a collapsed heading **(call)**. | No-op. | No-op. |
| `Shift+F10` or `ContextMenu` | Opens the item's menu anchored below the row, highlighting it while shown **(owner)**. | Opens the heading's menu anchored below the heading **(owner)**. | Opens the text block's menu anchored below it **(owner)**. | Opens the selection menu anchored below the active row **(call)**. |

### Reordering, deleting and quick actions

| Key | Behavior |
|---|---|
| `Alt+ArrowUp` / `Alt+ArrowDown` | Moves the focused item, text block, heading (whole section), or multi-row selection one shown step up or down, reusing the existing move primitives (`queueDrop` / `queueSectionMove` / `queueGroupMove`). Works while filtered, stepping relative to shown rows just as dragging does. Keeps focus and selection on the moved row(s) after re-render **(call)**. |
| `Backspace` / `Delete` | Deletes the focused item, heading, text block, or multi-row selection (with the existing Undo notice and undo history), then moves focus to the next shown row, or the previous one if it was last **(call)**. |
| `Mod+C` / `Mod+X` / `Mod+V` | Copies, cuts, or pastes the focused item, text block, whole section (when a heading is focused), or multi-row selection of items ([move actions and clipboard](2026-12-10-move-and-clipboard-design.md)) **(owner, 2026-12-10)**. |
| `Mod+D` | Duplicates the focused item, text block, whole section (when a heading is focused), or multi-row selection of items (reusing `duplicateItems` / `duplicateText` / `duplicateSection`), keeping focus on the active row **(call)**. |

## Focus restoration and re-renders

- **Track by line (call).** Before any edit or re-render triggered while a row has focus, the view
  records the focused row's line (mapped through `LineMap` / `TrackedLine` when lines move). After
  rendering, focus is re-applied to the matching row if it is still shown, or to the nearest
  remaining shown row if it was removed or hidden (such as an item ticked with zero archive delay).
- **Closing an editor or overlay (call).**
  - Closing a card (`Escape`, `Enter` in title, or dismissing an empty new item) returns focus to
    that item's row (or the nearest shown row if an empty new item was discarded).
  - Closing a text editor (`Escape`) returns focus to that text block (or nearest shown row if an
    empty new text was discarded).
  - Finishing or canceling a heading rename (`Enter` / `Escape`) returns focus to that heading.
  - Closing a keyboard-opened menu (`Escape`) returns focus to the row that opened it (card
    popovers continue returning focus to the button that opened them).
- **No stolen focus on background updates (call).** Outside file changes restore focus to the
  tracked row only if focus was already inside the list's rows before the re-render.

## Interaction with Obsidian and existing shortcuts

- **Registered on `view.scope` vs. view DOM `keydown` (call).**
  - `Mod+A`, `Mod+C`, `Mod+X`, `Mod+V` and `Mod+D` register on `view.scope` (in `src/view/keys.ts`),
    returning `true` whenever focus is in a text field, card, editor or drawn list block so Obsidian
    and the browser keep their normal behavior there.
  - Row-level keys (`ArrowUp`, `ArrowDown`, `Home`, `End`, `ArrowLeft`, `ArrowRight`, `Enter`,
    `Space`, `Shift+F10`, `ContextMenu`, `Alt+ArrowUp`, `Alt+ArrowDown`, `Backspace`, `Delete`)
    run on the list view's delegated `keydown` handler when `target` is inside a shown row or
    `.princelists-scroll` (and never inside a field, card, editor, popover or nested `princelists`
    block).
- **IME composition (call).** Every key handler ignores events with `evt.isComposing`.
- **No default Obsidian command hotkeys.** All shortcuts are view-scoped, obeying Obsidian's plugin
  guidelines.

## Every device

- **Desktop (macOS, Windows, Linux):** Full keyboard navigation and all shortcuts above. `Mod`
  maps to `Cmd` on macOS and `Ctrl` on Windows/Linux; `Alt` maps to `Option` on macOS and `Alt` on
  Windows/Linux. `Shift+F10` works on every desktop OS; the `ContextMenu` key also works on Windows
  and Linux.
- **Tablet (iPadOS, Android):** Works identically with an external/hardware keyboard. Opening a
  card via keyboard `Enter` focuses the title field (unlike a finger tap, which keeps the
  on-screen keyboard down). Touch targets, hold-to-select and touch dragging are unchanged.
- **Phone (iOS, Android):** No visual change for touch users; `:focus-visible` keeps touch taps
  free of focus rings, and tapping a row never forces the on-screen keyboard up. If a hardware
  keyboard is paired, all shortcuts work as on tablet.
- **Screen readers (VoiceOver, NVDA, TalkBack):**
  - Item rows keep their `<input type="checkbox">` with its hidden label inside the `<li>` so
    focusing a row reads its title, state and metadata cleanly, and `aria-describedby` continues
    to announce `"Selected"` for selected rows.
  - Headings keep `role="heading" aria-level="2"` and update `aria-expanded` on their collapse
    button when toggled via `Space` / `ArrowLeft` / `ArrowRight`.
  - Keyboard-triggered menus, moves, ticks and deletes announce state changes through the existing
    live regions and notices (such as the Undo notice on delete and the selection count live
    region on `Mod+A` / `Shift+Arrow`).

## Not in this design

- **Schedule view keyboard navigation.** Deferred to a follow-up design **(owner, 2026-12-06)**.
- **Embedded `princelists` blocks inside notes.** Deferred to a follow-up design **(owner,
  2026-12-06)**.
- **Unmodified single-letter shortcuts (`s`, `d`, `t`, `j`, `k`).** Kept out by design: WCAG 2.1
  SC 2.1.4 (Character Key Shortcuts) warns against single-character shortcuts unless they can be
  turned off or remapped, and they are harder to guess than standard navigation keys and row menus
  (`Shift+F10` / `Enter`) **(call)**.

## Risks to check during the build

1. **Obsidian's own `Mod+A` / `Alt+ArrowUp` / `Alt+ArrowDown` handlers:** verify on macOS and
   Windows that Obsidian's app scope does not intercept `Mod+A` or `Alt+ArrowUp`/`Down` before the
   list view's `Scope` or `keydown` handler sees them.
2. **Focus survival across `render()`:** `takeRow` / `takeText` reuse DOM nodes when content is
   unchanged, but moving or ticking a row replaces or reorders DOM nodes. Verify that focus is
   restored synchronously after DOM updates without scrolling jumps or losing the active element
   in pop-out windows (`contentEl.doc.activeElement`).
3. **Opening a menu via `Shift+F10` on macOS and Windows:** verify `menu.showAtPosition` places
   the menu cleanly within the viewport when the focused row is near the bottom of the pane, and
   that pressing `Escape` returns focus to the row rather than `document.body`.
4. **Screen reader announcement on `<li>` focus:** check with VoiceOver on macOS that focusing an
   item `<li>` reads the item title, checked state, date/star metadata and `"Selected"` clearly
   without duplicating the checkbox label.

## Docs to update in the build

- **[Step one design](2026-10-20-prince-lists-design.md), "Left to the builder":** note that list
  view keyboard navigation is now governed by this spec.
- **[Selecting several rows](2026-11-07-select-several-design.md):** update the `#125` pointers for
  arrow-key movement and `Cmd+A` to link here.
- **[AGENTS.md](../../../AGENTS.md):** add this spec to the design list.
- **[README.md](../../../README.md):** expand the **Shortcuts** bullet under **Keys and devices**
  with the new list view shortcuts.
