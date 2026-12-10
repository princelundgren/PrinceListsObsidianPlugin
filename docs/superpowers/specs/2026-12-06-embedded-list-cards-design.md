---
status: live
verified: 2026-12-07
governs: [src/**, styles.css]
---

# PrinceLists for Obsidian: full item cards in embedded lists

An embedded `princelists` code block opens its items into the same full item card as the list view,
so users can read and edit notes, checklists, tags, stars, dates, reminders and repeats without
leaving the note **(owner, 2026-12-06)**. A new **Insert embedded list** command inserts the code
block from a list picker so users do not have to type it by hand **(owner, 2026-12-06)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the owner decided it on 2026-12-06; **(call)** means the designer did, and a
builder may revisit it. Step one's rules still hold: only documented Obsidian APIs, Obsidian's CSS
variables, no `:has()`, and no reaching into Obsidian's own DOM.

## At a glance

- **Full item cards inside top-level embedded lists (owner).** Clicking a row in a `princelists`
  block (outside its checkbox, tick zone or a link) opens the item's full card in place: title,
  notes editor (with checklists, links, images and formatting), tags, star, repeat, date/reminder
  and the `...` menu.
- **Header `+` button opens a full card (owner).** A quiet `+` icon button sits in the block's
  header row beside the list title link, right where new items appear. Clicking it inserts an empty
  item as the list's first item and opens its card with the cursor in the title, matching the `+`
  button in the list view; closing it while empty removes it again. Right-clicking `+` on desktop
  offers **New item**, **New text** (when a text place exists), **New heading**, and **Paste**.
- **Full desktop right-click menu (owner).** Right-clicking a row in an embedded list on desktop
  opens the same quick menu as in the list view (Tick/Untick, Tag..., Star, Repeat..., Set date...,
  Remove date/time, New item below, New text below, New heading below, Move to…, Cut, Copy, Paste
  below, Duplicate, Edit in Markdown, Delete item), plus **Open in list** **(call)**.
- **Nested blocks stay simple (owner).** A `princelists` block embedded inside a list's note or
  another item's notes keeps the lightweight inline title editor and adds **Open in list**, so a
  card never opens inside another card's notes editor.
- **Insert embedded list command (owner).** An editor command opens a fuzzy picker of the vault's
  lists and inserts a `princelists` code block linking the chosen list at the cursor.

## Opening, closing and editing cards

- **Replaces the inline title field for top-level blocks (owner).** A top-level `ListBlock` (one
  whose `containerEl` is not inside `.princelists-content` or `.princelists-block`) hosts one open
  card at a time, through a shared `CardHost` interface extracted from `PrinceListView` **(call)**.
- **Opening a card:** clicking a row opens its card in place of the row, focusing the title on
  desktop so typing goes straight in and leaving it unfocused on mobile so the on-screen keyboard
  does not pop up; the card element takes focus so `Escape` reaches it, matching the list view.
  While a card is open, clicking another row's title or tick zone only closes the open card, while
  clicking another row's checkbox ticks it without closing the card, matching the list view.
  Clicking **New item** opens the card with focus at the end of the title.
- **Closing a card (call):**
  - Pressing `Escape` while focus is inside the card (and no popover or modal is open) closes it.
  - Clicking outside the card — elsewhere in the block, or anywhere else in the note or workspace —
    closes it, except while a card popover, tag field, modal, tag sheet or menu is open (in which
    case those handle the click first, without inspecting Obsidian's own DOM). A document-level
    `pointerdown` listener registered through `registerDomEvent` on the `MarkdownRenderChild`
    closes the card when none of those is open and the target is outside the card.
  - Lifting another row to drag closes the open card first, as the inline field did.
  - Opening a card in one `ListBlock` closes any open card in another `ListBlock` in the same
    document **(call)**, keeping focus and popovers unambiguous when a note embeds two lists.
- **Saving and outside changes (call):**
  - Typing in the title or notes updates the block's in-memory text immediately and schedules a
    debounced save (2 seconds, matching Obsidian's `TextFileView`) through `vault.process` with
    `WriteEchoes`. Closing the card, starting a queued action (`guardedWrite`), or unloading the
    block flushes any unsaved typing immediately.
  - While a card is open, outside changes to the list file update the card's unfocused fields and
    keep the card open; if the card's item is deleted elsewhere while focused, `cardLost` locks its
    fields and offers "Copy text" if typing was lost, matching the list view.
  - As in [step two](2026-10-27-prince-lists-step-2-design.md), Cmd+Z in a block stays local to the
    open field or notes editor and does not step through other edits in the note or an open list
    view **(owner, 2026-11-04)**.
- **Live Preview isolation (call):** clicks, keys and typing inside an open card stop propagation so
  Obsidian's Live Preview editor does not switch the `princelists` code block back to raw Markdown
  while the user is editing a card. Pressing the block's code-edit button or cursoring into the
  fence still edits the block's source as usual, and `onunload()` flushes/destroys the card cleanly.

## Popovers, menus and Open in list

- **Card popovers inside a note (call):**
  - Because `.princelists-block` uses `container-type: inline-size` (which establishes a containing
    block for `position: fixed` descendants) and sits inside Obsidian's code block wrapper, date
    and repeat pickers open in Obsidian's `DateSelectorModal` and `RepeatModal` on every device so
    they are never clipped by a short or narrow embedded list.
  - On desktop, the inline tag field works inside the card (Obsidian mounts its `AbstractInputSuggest`
    list on `document.body`, outside the block); on mobile, tags use the tag sheet modal.
- **Desktop right-click menu (owner):**
  - Reuses `itemQuickMenu` (Tick/Untick, Tag..., Add/Remove star, Repeat..., Set date..., Remove
    date, Remove time), followed by **New item below**, **New text below**, **New heading below**,
    then **Move to…**, **Cut**, **Copy**, **Paste below**, **Duplicate**, **Open in list**, **Edit
    in Markdown**, and **Delete item**
    ([move actions and clipboard](2026-12-10-move-and-clipboard-design.md)).
  - Selecting **Set date...**, **Repeat...** or **Tag...** opens the item's card in the block with
    that control open, matching the list view.
- **Headings (owner, 2026-12-06):** top-level embedded lists match the list view's heading muscle
  memory:
  - Headings show collapse/expand arrows in the checkbox column; collapsing is local to the block,
    and adding or dropping an item into a collapsed section expands it.
  - Right-clicking a heading on desktop (or tapping it on mobile when no card is open) opens the
    heading menu: **New item**, **New text**, **New heading below**, **Rename heading**,
    **Tag...** (in Obsidian's tag modal so it is never clipped), **Move section to list…** (when
    other lists exist), **Cut section**, **Copy section**, **Paste**, **Duplicate section**,
    **Edit in Markdown**, **Collapse all headings** / **Expand all headings**, and
    **Delete heading** (with Undo).
  - Headings can be dragged to reorder sections, matching the list view.
- **Text blocks between items (owner, 2026-12-06):** top-level embedded lists render, edit, drag
  and right-click text blocks between items just like the list view (**New item below**, **New text
  below**, **New heading below**, **Cut**, **Copy**, **Paste below**, **Duplicate**, **Edit in
  Markdown**, and **Delete text** with Undo).
- **Selecting several rows and the action bar (owner, 2026-12-07):** top-level embedded lists
  support the same multi-row selection as the list view (Cmd+click, Shift+click, mouse or touch
  hold, **Select** in a row or heading menu, Shift+Up / Shift+Down while focused, dragging a
  selected row to move the whole selection, and the selection right-click menu). While selecting,
  the selection action bar (**Done**, **Move to**, **Date**, **Delete**, **More**) sits sticky at
  the bottom of the block so it never covers rows in a short list and stays visible while scrolling
  a long one **(call)**. **Set date…** and **Tag…** open in modals (`DateModal` and `TagModal`) so
  they are never clipped by the block's container **(call)**. Nested compact blocks do not select
  rows.
- **Card `...` menu (call):** shows **Move to…**, **Cut**, **Copy**, **Duplicate** (all four
  hidden while the item is an unsaved new empty item), **Open in list**, **Edit in Markdown**, and
  **Delete item**.
- **Open in list (call):** reuses the Schedule view's `openItem` flow (`src/view/open-item.ts` and
  `showList`): opens the list in an existing tab or a new tab and opens that item's card there.

## Nested blocks (inside another list's notes)

- **Detection (call):** a `ListBlock` checks
  `this.containerEl.closest('.princelists-content, .princelists-block')` on load. When true, it
  runs in **compact mode**.
- **Behavior in compact mode (owner):**
  - Keeps step two's lightweight inline title field (`block-fields.ts`), tick, drag and delete.
  - Adds **Open in list** to the desktop right-click menu (alongside **Delete item**) and a quiet
    open-in-list icon button beside the trash icon in the open title field on mobile **(call)**, so
    users can still reach the nested item's notes in one tap without cards-inside-cards.

## Insert embedded list command

- **Command (owner):** `insert-embedded-list` — **"Insert embedded list"**, registered via
  `editorCallback` (`@since 0.12.2`, documented in `obsidian.d.ts`), so it appears whenever an
  editor is active. No default hotkey.
- **Picker (call):** opens a `FuzzySuggestModal<TFile>` (`@since 0.9.20`) listing every Markdown
  file in the vault that has the PrinceLists marker (excluding the current note, which cannot embed
  itself). Shows each list's basename and folder path when duplicated, sorted by basename. If the
  vault has no other lists, shows a notice `"No lists to insert."` instead of an empty modal.
- **Inserted text (call):** uses `app.metadataCache.fileToLinktext(file, sourcePath, true)` wrapped
  in `[[...]]` so the block always gets a valid wikilink even when the user has disabled
  "Use [[Wikilinks]]" in Obsidian's settings:

  ````markdown
  ```princelists
  [[Groceries]]
  ```
  ````

  Inserted on its own lines at the cursor (adding a leading newline if the cursor is mid-line, and
  a trailing newline after the closing fence) so it renders immediately when the cursor moves on.

## Every device

- **Desktop:** Full card opens inline within the note's readable line width. Hover states, right-
  click quick menu, date/repeat modals, and inline tag field match the list view.
- **Tablet:** Uses `princelists-is-mobile` touch target sizing (44 px controls), modals for date
  and repeat, tag sheet for tags, and works with touch, pen, mouse and external keyboard.
- **Phone:** Card spans the block's full width with no horizontal overflow; tapping a row opens the
  card without triggering the on-screen keyboard (tapping the title or notes opens it); date,
  repeat and tag controls open in modals/sheets that clear the on-screen keyboard.
- **Keyboard:** `Tab` / `Shift+Tab` moves through the card's checkbox, title, notes, tag button,
  star, repeat, date and `...` button. `Escape` closes popovers first, then the card. `Shift+Enter`
  in the title adds a new item below and opens its card. (Arrow-key navigation across closed rows
  in embedded blocks remains deferred per the keyboard navigation design.)
- **Screen readers:** Preserves the card's checkbox `aria-label`, button `aria-label`s (`Add star` /
  `Remove star`, `Item actions`, etc.), and modal/popover focus management from the list view.

## Not in this design

Deferred to a follow-up phase **(owner, 2026-12-06)**:

- **Block-level filtering** (e.g. embedding only one heading, `#tag`, or starred items).
- **Show archived items** toggle and tag strip inside embedded lists.
- **Row-level keyboard navigation** across closed rows (tracked separately by the keyboard
  navigation design).

## Docs to update in the build

- **[Step two](2026-10-27-prince-lists-step-2-design.md), "A list inside another note":** update
  the card, menu, nested-block and insert-command notes and link here.
- **[AGENTS.md](../../../AGENTS.md):** add this spec to the design list.
- **[README.md](../../../README.md):** mention editing item cards/notes in embedded lists and the
  **Insert embedded list** command.
