---
status: live
verified: 2026-12-10
governs: [src/constants.ts, src/core/group-menu.ts, src/core/share.ts, src/view/block-menu.ts, src/view/item-clip-menu.ts, src/view/list-pane-menu.ts, src/view/schedule-click.ts, src/view/schedule-view.ts, src/view/section-menus.ts, src/view/selection-menu.ts, src/view/share-actions.ts, styles.css]
---

# PrinceLists for Obsidian: share a list, section, selection, item or Schedule

There is no quick way to send a list, a section, a few items or the Schedule to someone else or to
another app (such as a shopping list to a chat) without switching to Markdown and stripping
frontmatter and internal IDs by hand. While **Copy** puts raw Markdown on the clipboard for pasting
inside Obsidian, **Share** formats readable plain text for people and other apps **(owner,
2026-12-10)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the owner decided it on 2026-12-10; **(call)** means the designer did, and a
builder may revisit it. Step one's rules still hold: only documented Obsidian and Web APIs,
Obsidian's CSS variables, no `:has()`, no default hotkeys on Obsidian commands, and never rewriting
a list file.

## At a glance

- **Readable plain text (owner).** Keeps item titles, checkboxes (`- [ ]` / `- [x]`), stars (`⭐`),
  dates (`⏳`, `📅`, `🛫`), reminders (`⏰`), repeats (`🔁`, `🔚`), priorities, `#tags`, headings,
  indented notes and visible text blocks. Strips frontmatter, internal done timestamps (`✔`, `✅`,
  `❌`), Tasks IDs (`🆔`, `⛔`) and Obsidian block IDs (`^id`).
- **Shares what is currently shown (owner).** Whole-list, section and Schedule shares respect active
  search, tag and starred filters and **Show archived items** (skipping archived items by default).
- **Everywhere (owner).** Available from the list pane's `⋯` menu and list background menu, a
  heading's menu (**Share section**), the selection bar's **More** menu and multi-select right-click
  menu, a closed item's right-click menu, an open card's `⋯` menu, top-level embedded `princelists`
  blocks, and the Schedule's header share button and pane `⋯` menu.
- **Native share sheet with clipboard fallback (owner).** Uses the documented Web Share API
  (`navigator.share`) where available (iOS and iPadOS WKWebView), and falls back to
  `navigator.clipboard.writeText` with a clear notice on desktop and Android WebView (where
  `navigator.share` is not supported). Always labeled **Share** (or **Share section** on a heading).

## Plain-text format (`src/core/share.ts`)

All formatting is pure TypeScript in `src/core/share.ts`, joining lines with `\n`.

- **Items (owner):**
  - Each item renders as `- [ ] <content>` (open) or `- [x] <content>` (done), where `<content>`
    keeps the title, star (`⭐`), repeat end (`🔚`), dates (`⏳`, `📅`, `🛫`), reminder (`⏰`),
    repeat (`🔁`), priority and `#tags`, while stripping internal done timestamps (`✔`, `✅`, `❌`),
    Tasks IDs (`🆔`, `⛔`) and Obsidian block IDs (`^id`).
  - If an item has notes (`getItemNotes`), each non-blank note line follows indented by two spaces
    (`  `); blank lines inside multi-paragraph notes stay empty with no trailing spaces, and trailing
    blank lines are trimmed **(call)**.
  - An item with neither `<content>` nor notes is omitted **(call)**.
- **Headings, text blocks and untouched blocks (call):**
  - A section heading renders as its plain text (`headingText`, without `#` markers), separated from
    previous content by a blank line.
  - A visible text block or untouched block renders as its trimmed text, separated from neighboring
    blocks by a blank line.
- **Whole list (`formatSharedList`):**
  - Uses `visibleSections` with the view's current filter (`showArchived`, `starredOnly`, `find`,
    `lit`), passing an empty `collapsed` set so collapsing a heading for scrolling does not silently
    drop its items when sharing the list **(call)**.
  - Omits sections whose visible rows produce no formatted lines (for example, headings with no
    matching items under an active filter).
  - Prepends the list's title (file basename) followed by a blank line when non-empty **(call)**.
  - Returns `null` when nothing is visible to share.
- **One section (`formatSharedSection`):**
  - Formats only the chosen heading's section, using the view's current filter (with `collapsed`
    ignored so sharing a collapsed section still shares its visible items) **(call)**.
  - Prepends the heading's plain text above its rows. Returns `null` when the section has no
    visible rows to share.
- **Selection (`formatSharedSelection`):**
  - Formats the selected items and headings in file order.
  - A selected heading includes its plain text; a selected item formats as above (with its notes).
  - Unlike **Cut** and **Copy**, **Share** stays available when headings are selected alongside
    items, since sharing is read-only and cannot orphan items **(call)**.
  - Returns `null` when no selected row produces shareable text.
- **Single item (`formatSharedItem`):**
  - Formats one item and its notes. Returns `null` if the line is not an item or is empty.
- **Schedule (`formatSharedSchedule`):**
  - Formats whatever the Schedule currently shows:
    - When a calendar day is selected: title is `Schedule — <full day label>`, followed by that day's
      filtered items.
    - Otherwise: title is `Schedule`, followed by the visible non-empty groups (`Overdue`, `Today`,
      `Upcoming`), including collapsed groups so a collapsed group isn't silently lost while
      respecting active search, tag and starred filters **(call)**.
  - **Group by list** lists each group's items under their list name; **Sort by date** appends
    `(<List name>)` to each item **(call)**:
    - Grouped by list: `<List name>` line followed by its `- [ ] <content>` items (and indented notes).
    - Sorted by date: `- [ ] <content> (<List name>)` (and indented notes).
  - Returns `null` when no items are currently shown.

## How Share delivers text (`src/view/share-actions.ts`)

`obsidian.d.ts` has no share API. Delivery uses only documented Web APIs on the view's window
(`win = el.win`):

1. Build the `{ title, text }` payload **synchronously** inside the click handler (reading live
   `view.text`, which updates synchronously on every keystroke) so user-gesture activation is
   preserved for `navigator.share`.
2. If the payload is `null`, show `new Notice('Nothing to share.')` and return.
3. If `typeof win.navigator?.share === 'function'`, call `await win.navigator.share({ title, text })`:
   - On success, return quietly (the OS share sheet itself confirms the action).
   - If the error has `name === 'AbortError'`, the user canceled the share sheet — return quietly.
   - On any other error (for example, `NotAllowedError` if the platform refused sharing), fall back
     to the clipboard path below.
4. Fallback (desktop Electron, Android System WebView, or failed `navigator.share`):
   - Call `await win.navigator.clipboard.writeText(text)`.
   - On success, show a concise notice (`'List copied to clipboard.'`, `'Section copied to clipboard.'`,
     `'Selection copied to clipboard.'`, `'Item copied to clipboard.'`, or `'Schedule copied to clipboard.'`).
   - On failure, log the error and show `new Notice("Couldn't copy to the clipboard.")`.

## Menu placement and icon

- **Icon:** `share-2` (Lucide, built into Obsidian) **(call)**.
- **Where it appears (owner):**
  - **List pane `⋯` menu (`src/view/list-pane-menu.ts`):** `Share` (when `isListText(view.text)`).
  - **List background menu (`src/view/section-menus.ts`):** `Share` (right after `Paste`).
  - **Heading menu (`src/view/item-clip-menu.ts`, `src/view/section-menus.ts` & `src/view/block-menu.ts`):**
    `Share section` (after `Duplicate section`).
  - **Closed item menu (`src/view/item-clip-menu.ts`):** `Share` (after `Duplicate`, before the
    separator, in both `PrinceListView` and top-level embedded `ListBlock`).
  - **Open card `⋯` menu & card right-click menu (`src/view/item-clip-menu.ts`):** `Share` (after
    `Duplicate`, hidden while `isNewEmptyItem` is true, in both `PrinceListView` and top-level
    embedded `ListBlock`).
  - **Multi-select context menu & selection bar `More` menu (`src/core/group-menu.ts` &
    `src/view/selection-menu.ts`):** `Share` (in the clipboard group after `Duplicate`, available
    whenever any item or heading is selected).
  - **Embedded block `+` context menu (`src/view/block-menu.ts`, desktop):** `Share` (shares the
    embedded list, right after `Paste`).
  - **Schedule (`src/view/schedule-view.ts` & `src/view/schedule-click.ts`):** a **Share schedule**
    icon button in the Schedule's title row beside the sort and filter buttons (reachable in
    sidebars where Obsidian hides the view header), plus `Share` in the Schedule pane `⋯` menu
    (after `Show starred only`).

## Every device

- **Desktop (macOS, Windows, Linux):** Reachable from every right-click menu, the list and Schedule
  pane `⋯` menus, the Schedule's title-row share button (including in sidebars), open card `⋯`
  menus, and the selection bar's **More** menu. Copies clean plain text to the clipboard with a
  confirmation notice.
- **Tablet (iPadOS, Android):** Reachable without right-click via the list pane `⋯` menu, the
  Schedule's title-row share button and pane `⋯` menu, heading tap menus, open card `⋯` menus, and
  the selection bar's **More** menu. Opens the native share sheet on iPadOS (`navigator.share`);
  copies to clipboard with a notice on Android.
- **Phone (iOS, Android):** Same touch-first entry points as tablet, using Obsidian's native `Menu`
  and existing selection bar buttons. Opens the iOS share sheet via `navigator.share`; copies to
  clipboard with a notice on Android WebView.
- **Screen readers (VoiceOver, NVDA, TalkBack):** Uses Obsidian's standard `Menu` entries and
  `Notice` announcements (`"List copied to clipboard."`, `"Nothing to share."`, etc.).

## Privacy

Handing text to the OS share sheet (`navigator.share`) or the clipboard (`navigator.clipboard.writeText`)
runs only when the user clicks **Share** and makes no network request from the plugin. The README's
**Good to know** section discloses this alongside clipboard access.

## Not in this design

- **Custom share-format settings or export dialog:** a single clean plain-text format keeps Share
  one click; raw Markdown is already available via **Copy** **(call)**.
- **Nested compact embedded blocks (`block.compact`):** unchanged **(call)**.
