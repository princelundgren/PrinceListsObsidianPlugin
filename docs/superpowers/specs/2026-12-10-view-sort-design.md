---
status: live
verified: 2026-12-10
governs: [src/core/sort.ts, src/core/display.ts, src/view/filter.ts, src/view/list-sort.ts, src/view/list-buttons.ts, src/view/list-pane-menu.ts, src/view/list-view.ts, src/view/list-clear.ts, src/view/redraw.ts, src/view/render-list.ts, src/view/events.ts, src/view/section-menus.ts, src/view/tick.ts, src/view/drag-host.ts, src/view/drag-mouse.ts, src/view/drag-touch.ts, src/view/keyboard-nav.ts, styles.css]
---

# PrinceLists for Obsidian: view-only sort in the filter row

Inside a list, items always show in file order. Reordering a long list by date, star, title, or
ticked state currently requires dragging items or rewriting the file. This design adds a
**view-only sort** in the list view's filter row that reorders displayed items without modifying
the Markdown file, and restores the original file order as soon as the sort or filter row is
closed **(owner, 2026-12-10)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the maintainer decided it on 2026-12-10; **(call)** means the designer did, and
a builder may revisit it. Step one's rules still hold: only documented Obsidian APIs, Obsidian's CSS
variables, no `:has()`, no default hotkeys on Obsidian commands, and never rewriting a list file.

## At a glance

- **View-only, never writes to Markdown (owner).** Sort lives on `PrinceListView` alongside
  `filter` and `starredOnly`, never in the file or view state. Opening a list always starts in
  file order (`none`). Closing the filter row (filter icon or `Escape`) resets the sort to `none`
  and returns every item to its original position.
- **Lives in the filter row (owner).** A **Sort** pill button sits beside **Starred** and
  **Archived** in the list view's filter row, opening an Obsidian `Menu` with five choices:
  **Default order**, **By date**, **Starred first**, **Alphabetical (A–Z)**, and **Unticked before
  ticked**. Also reachable from the list pane's `⋯` menu and the desktop list background menu
  (opening the filter row without focusing it when a sort is chosen, matching **Show starred
  only**) **(call)**.
- **Contiguous item runs, archived included (owner).** Within each section, items are sorted inside
  each contiguous run of items so headings, text blocks, and untouched blocks stay in place. All
  shown items in a run sort together, including archived items when **Show archived items** is on.
- **No accidental file reorders while sorted (call).** Mouse drag, touch drag, and keyboard
  `Alt+Arrow` reordering are disabled while a sort is active (touch-hold still selects rows on
  mobile), so users cannot reorder the underlying Markdown against a temporary visual order.

## Sort modes and tie-breaking

`ListSort` is `'none' | 'date' | 'starred' | 'alpha' | 'unticked'`. Every sort is stable, so ties
preserve file order **(call)**:

- **By date (`date`):** Soonest `when` (`YYYY-MM-DD`) first, undated items last. When two items
  share the same day, items with a reminder on that day come first ordered by reminder time (using
  the calendar setting's `defaultReminderTime` for date-only reminders, matching the Schedule view's
  `inScheduleOrder`), followed by items without a same-day reminder.
- **Starred first (`starred`):** Starred items before unstarred items.
- **Alphabetical (`alpha`):** Case-insensitive `localeCompare` on the item's display `label`
  (title, or trailing marks/text when the title is empty).
- **Unticked before ticked (`unticked`):** Open items (`!done`) before ticked items (`done`).

Sorting does not count as filtering (`isFiltered` stays `false` when only a sort is active), so
collapsed headings stay collapsed and untouched blocks stay visible **(call)**.

## UI, state, and interactions

- **Filter row pill (`princelists-sort-toggle`):** Styled like the **Starred** and **Archived**
  outline pills (`--input-height`, `--tag-radius`, `--background-modifier-border`). Uses Lucide's
  `arrow-up-down` icon. Shows `"Sort"` when inactive, and the active mode's short label (`"By date"`,
  `"Starred"`, `"A–Z"`, `"Unticked"`) in `--text-accent` when active. On narrow panes
  (`@container (max-width: 480px)`), the text label hides to match **Starred** and **Archived**,
  keeping the lit icon and tooltip (`"Sort: By date"`).
- **Sort menu:** Clicking the pill opens an Obsidian `Menu` anchored below the pill via
  `showViewMenu`. Choosing the currently active sort toggles it back to `'none'`; choosing
  **Default order** also resets to `'none'`.
- **List pane `⋯` menu and background menu:** Include **Sort…** (opening the same `Menu`). Choosing
  a sort while the filter row is closed opens the filter row (`view.filter = ''`) without focusing
  the search field, matching **Show starred only**.
- **Open cards and ticking:**
  - `renderList`'s `placeCard` matches an open card by exact `titleLine` when `card.replaces` is
    true, so sorting an item before or after its file position never misplaces or duplicates the
    open card.
  - Ticking or unticking an item while sorted by `unticked` triggers a redraw so the item moves
    into its new group immediately.
- **Reordering guard:** While `view.sortBy !== 'none'`, mouse drag does not start a lift, touch
  hold still selects rows on mobile but does not arm a drag, and `Alt+Arrow` shows a brief notice
  (`"Clear sort to reorder items."`) instead of writing a file reorder.

## Every device

- **Desktop (macOS, Windows, Linux):** Filter row pill opens a native-style Obsidian `Menu` anchored
  below the button; also reachable from the list pane `⋯` menu and right-clicking the list
  background. Keyboard users can tab to the pill and press `Enter` or `Space`, and press `Escape`
  in the search field to clear the sort and close the filter row.
- **Tablet (iPadOS, Android):** Pill meets `--input-height` touch targets with full label on wide
  panes and icon-only on narrow split panes. Opens Obsidian's adaptive `Menu`.
- **Phone (iOS, Android):** Filter row stays single-row (`@container (max-width: 480px)`), showing
  the `arrow-up-down` icon at `--input-height` square touch target, lit in `--text-accent` while
  sorted. Tapping the pill does not dismiss the on-screen keyboard on `mousedown`, and tapping
  opens Obsidian's mobile bottom sheet menu. Also reachable from the list pane `⋯` menu.
- **Screen readers (VoiceOver, NVDA, TalkBack):** The pill carries `aria-haspopup="menu"`,
  `aria-pressed` (`"true"` while sorted), and a descriptive tooltip / accessible label naming the
  active sort. Obsidian's `Menu` provides standard menuitem semantics and checked state.

## Not in this design

- **Persisting sort in frontmatter or reordering Markdown:** Deliberately excluded; sort is a
  temporary view-only control in the filter row **(owner)**.
- **Per-heading sort or embedded block sort:** Omitted because sort lives in the list view's filter
  row, which embedded blocks do not have **(call)**.
