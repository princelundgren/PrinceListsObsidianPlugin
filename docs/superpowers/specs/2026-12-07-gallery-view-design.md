---
status: live
verified: 2026-12-07
governs: [src/**, styles.css]
---

# PrinceLists for Obsidian: a gallery view for a list

A list whose items carry photos—such as a cookbook, a wishlist, or a travel board—can switch from
rows to a picture gallery (#68). The choice is saved in the list's frontmatter so it travels with
the Markdown file across devices **(owner, 2026-12-07)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the maintainer decided it on 2026-12-07; **(call)** means the designer did, and a
builder may revisit it. Step one's rules still hold: only documented Obsidian APIs, Obsidian's CSS
variables, no `:has()`, and never re-serializing frontmatter.

## At a glance

- **Permanent per-list toggle in the pane menu (owner).** Gallery mode is a property of the list,
  not a temporary filter. A checked **Gallery view** item in the list's pane (`...`) menu toggles
  it, alongside a **Toggle gallery view** command in the command palette (no default hotkey).
- **Persisted in frontmatter (owner).** Turning gallery view on writes `princelists-view: gallery`
  into the list's frontmatter; turning it off removes that line so default row lists keep only
  `princelists: true`.
- **Picture card with corner badges, title, and tags (owner).** Each item shows its first
  resolvable vault picture at the top with corner badges overlaid on the media slot (checkbox,
  star, date/repeat/reminder), followed by its rendered title and tail tags in the card body.
- **Placeholder cards for items without a picture (owner).** Items with no resolvable vault picture
  render as quiet placeholder cards in the same grid so nothing disappears from the list.
- **Centered modal card on click (owner).** Clicking a gallery card opens the existing item card
  in a centered dialog over the gallery (`max-width: 580px`) with embedded note images capped in
  both width and height (`420px × 280px`) so the photo, notes editor, tags, and toolbar stay
  visible together while the grid stays stationary behind it.
- **Headings and text blocks stay full width (owner).** Collapsible headings remain full-width
  section dividers above each section's grid, and text blocks remain full-width between grids.
- **List view only in v1 (owner).** Embedded `princelists` code blocks stay as rows in v1.

## Frontmatter and toggling

- **Property name and values (call).** `princelists-view: gallery` enables gallery mode; omitting
  the property (or setting any value other than `gallery`) renders the default row layout. Using
  `princelists-view` keeps `princelists: true` untouched so older versions of the plugin still open
  the file as a list, and leaves room for future layouts without adding more boolean keys.
- **Reading (call).** `isGalleryList(text)` parses leading frontmatter with Obsidian's
  `getFrontMatterInfo` and `parseYaml` (as `isListText` does in `src/obsidian/marker.ts`), returning
  `true` only when the mapping has `princelists-view` equal to `'gallery'` (case-insensitive trim).
- **Surgical line edits and undo (call).** Toggling uses a pure planner in `src/core/` (following
  `src/core/marker-edit.ts`, `src/core/list-tags-edit.ts`, and `applyMarkerEdit`), never
  `fileManager.processFrontMatter`. Every byte outside the inserted, updated, or removed
  `princelists-view` line stays as written, preserving line endings and final newline. Writes go
  through `enqueueAt` + `writePlanned` with `ownEdit(plan.start, text, next, editKind)` (passing
  `'insert'`, `'delete'`, or `'change'` by line-count delta so `followRange` keeps any open notes
  visit intact) and verify post-edit YAML (`sameButView`). Because the write lands through
  `writePlanned`, `Mod+Z` / `Mod+Shift+Z` undo and redo the toggle via `EditHistory`.
- **Refusal handling (call).** If frontmatter is not a YAML mapping, `princelists-view` spans
  multiple lines, appears more than once, or cannot be located when turning gallery mode off
  (`'not-found'`), or if `sameButView` fails, the toggle refuses without writing and shows a
  `Notice`: `"The list's view can't be changed here. Use Show file properties."`
- **External changes and `Turn into note` (call).** When the file changes outside the view (such as
  via Sync or editing Markdown properties), the next redraw reads `isGalleryList(view.text)` and
  switches layout automatically without a background write. `Turn into note` removes only
  `princelists: true` and leaves `princelists-view` untouched (harmless on a plain note, preserves
  the layout if turned back into a list).
- **Where the toggle lives (owner, call for command).**
  - Checked item **`Gallery view`** with Lucide icon `layout-grid` in `addListPaneItems`
    (`src/view/list-pane-menu.ts`), shown only when `isListText(view.text)` is true.
  - Command **`Toggle gallery view`** (`toggle-gallery-view`, no default hotkey), enabled via
    `checkCallback` when the active view is a `PrinceListView` showing a list.

## Thumbnail extraction and resolution

- **Vault pictures and videos in item notes only (call).** Gallery cards resolve only vault picture
  and video embeds (`![[...]]` and `![...](...)` whose extension is in `PICTURE_EXTENSIONS` or
  `VIDEO_EXTENSIONS`) found in the item's notes (embeds in item titles are ignored). Remote media
  URLs are excluded so scrolling a gallery never triggers unexpected network requests (consistent
  with the privacy rule and `embeddedFileLinks` in `src/core/picture-links.ts`).
- **Skip fenced and inline code (call).** A pure helper `itemMediaLinks(noteLines)` scans an
  item's note lines in reading order while skipping fenced code blocks (```` ``` ```` and `~~~`) and
  inline code spans (`` `...` ``) so code examples containing `![[example.png]]` or
  `![[example.mp4]]` do not become thumbnails.
- **First resolvable link wins (call).** The view iterates the extracted linkpaths and picks the
  first one for which `app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath)` returns a file,
  then loads `app.vault.getResourcePath(file)` on an `<img>` element with `loading="lazy"`,
  `decoding="async"`, `alt=""`, and `draggable="false"`.
- **Missing or broken image fallback (call).** If an item has no picture links, or none resolves to
  a vault file, the card renders a quiet placeholder area (`--background-secondary-alt` surface with a
  centered faint `image` Lucide icon) at the same aspect ratio so cards align cleanly in rows.
  A single capture-phase delegated `error` listener registered via `registerDomEvent` on
  `contentEl` (matching `pictures.ts`'s capture-phase `load` listener) swaps any broken thumbnail
  tile to the placeholder state.
- **Vault and cache refreshes (call).** `registerFileRedraws` (`src/view/notes-drawing.ts`) also
  schedules a debounced `view.render()` when the view is in gallery mode so images added, renamed,
  deleted, or resolved after startup update their tiles automatically (`drawnRows` keeps untouched
  tiles from flickering).

## Layout and card anatomy

- **Container class, no `:has()` (call).** On every redraw, `listSizerEl` sets
  `toggleClass('princelists-gallery', isList && isGalleryList(view.text))`, clearing the class for
  non-list files. All gallery styles scope under `.princelists-gallery` without `:has()`.
- **Width and responsive grid (call).**
  - `.princelists-sizer.princelists-gallery` widens up to `min(100%, 1120px)` so a wide desktop pane
    or landscape tablet can show 4–5 columns instead of stopping at `--file-line-width` (~700 px).
    The list title, list note, and filter bar stay comfortably readable inside it, while clicked
    items open in the centered modal dialog above the grid.
  - Each `<ul class="princelists-items">` becomes a CSS Grid:
    - Default (desktop and tablet): `grid-template-columns: repeat(auto-fill, minmax(200px, 1fr))`.
    - Narrow panes and phones (`.princelists-is-phone` and `@container princelists-view (max-width: 480px)`):
      `minmax(140px, 1fr)` so two columns fit cleanly on a 375 px phone without horizontal overflow.
  - Headings (`.princelists-heading`), text blocks (`.princelists-text`), and untouched blocks sit
    outside `<ul class="princelists-items">`, so they naturally span the full width of the sizer.
- **Card anatomy and row-style isolation (owner, call for proportions).** Each tile remains an
  `<li class="princelists-item">` with `LINE_ATTR`, keeping delegated click, tick, context-menu, and
  multi-select handlers intact:
  1. **Media slot & corner badges (owner):** 4:3 aspect-ratio container (`object-fit: cover`) at
     the top of the card, rounded to match the card's top corners, or the placeholder surface when
     there is no picture. Compact translucent badges sit in the corners: checkbox at top-left (with
     a 44 px touch target on mobile), star at top-right when starred, and date, repeat, and reminder
     at bottom-left when present.
  2. **Title:** Full-width rendered item title (`0.95em`, clamped to three lines with ellipsis)
     directly inside the card body.
  3. **Tags row (owner):** Tail tag chips sit on their own row under the title inside the card body
     so they have room to wrap cleanly without covering the photo.
  - **Uniform card heights (owner).** Grid rows use `align-items: stretch` with `height: 100%` on
    tiles and a consistent minimum body height so every card in a row matches height and cards
    across sections share a balanced rhythm.
  - `.princelists-gallery .princelists-item` resets `--princelists-reach: 0px` and keeps all four
    corners rounded when selected (`.princelists-selected-first` / `.princelists-selected-last`
    vertical-run corner flattening does not apply to tiles).
  - Done and archived items dim consistently with row mode (`.is-done`, `.is-archived`).
- **Opening and closing a card (owner).**
  - Clicking a tile opens the existing `Card` inside a centered modal overlay (`role="dialog"`,
    `aria-modal="true"`) mounted inside `view.contentEl` (below `--layer-popover` so date, repeat,
    tag, and context popovers appear cleanly above it). Unsized note images are capped at
    `max-width: min(100%, 420px)` and `max-height: 280px` in both gallery dialogs and normal list
    cards so notes and toolbar buttons stay on screen, while images with an explicit `|size` scale
    up to the card's width (`max-width: 100%`) **(owner, 2026-12-07)**.
  - Clicking the backdrop, pressing the close button, or pressing `Escape` closes the dialog and
    triggers `view.render()` so any photo, title, tag, star, or date change updates the gallery
    tile immediately.
- **Redraw stability (call).** `drawnRows` keys include whether the view is in gallery mode and the
  resolved thumbnail resource URL (or `null`). Ticking or editing one item moves untouched tiles
  without rebuilding or flickering their `<img>` elements.

## Interactions: drag, keyboard, and filtering

- **Mouse dragging (call).**
  - Thumbnail `<img>` elements have `draggable = false` so starting a drag anywhere on a tile drags
    the item rather than the image file.
  - When hovering over a gallery tile (`.princelists-gallery .princelists-item`), `drag-mouse.ts`
    aims using the horizontal midpoint (`clientX > left + width / 2`) instead of vertical `clientY`,
    and `.princelists-drop-above` / `.princelists-drop-below` render as a vertical accent bar on the
    tile's left or right edge.
  - Hovering over full-width headings and text blocks keeps vertical midpoint aiming and top/bottom
    drop bars.
- **Touch dragging (call).**
  - `drag-touch.ts` and `src/core/touch-drag.ts` extend to 2D in gallery mode: each tracked box
    records `{ left, right, top, bottom }` in scroller coordinates, `overGrid(boxes, x, y)` finds
    the tile containing `(x, y)` (falling back to the nearest tile in the visual row when over a
    grid gap or past the last tile of a partially filled row), and aims left/right by horizontal
    midpoint for gallery tiles (top/bottom for headings and text blocks).
  - `.princelists-lifted` translates in both axes (`translate(var(--princelists-lift-x, 0px), var(--princelists-lift, 0px))`)
    so a lifted tile follows a finger across columns as well as rows.
- **Filtering, Find, and tags (call).** Find highlighting, `Show archived items`, `Show starred only`,
  and the tag strip work identically in gallery mode because `visibleSections` and `paintFind`
  operate on the same `ItemRow` data and `.princelists-item-title` elements.
- **Multi-select (call).** Shift-click, Mod-click, long-press on mobile, `Mod+A`, and the selection
  action bar work identically on gallery tiles.

## Every device

- **Desktop:** Responsive multi-column grid (up to 1120 px wide inside `.princelists-sizer`,
  adapting from 2 columns in a narrow split pane to 4–5 columns in a wide pane). Hover outlines
  tiles using Obsidian's CSS variables; right-click opens the item context menu; `:focus-visible`
  shows a clear focus ring.
- **Tablet:** Uses `princelists-is-mobile` for 44 px checkbox touch targets while keeping desktop's
  `minmax(200px, 1fr)` column width (2–4 columns depending on orientation and split width), with
  full support for touch, mouse, and external keyboard.
- **Phone:** `.princelists-is-phone` uses a two-column grid (`minmax(140px, 1fr)`) with 44 px
  checkbox touch targets, no horizontal overflow, and a centered modal dialog inset cleanly from the
  screen edges. Tapping a tile opens the modal without fighting the on-screen keyboard; when the
  title or notes field takes focus, it scrolls cleanly into view.
- **Keyboard:** Roving tabindex continues on `.princelists-item`, `.princelists-heading`, and
  `.princelists-text`. Inside gallery mode:
  - `ArrowLeft` / `ArrowRight` on a tile move focus to the previous/next navigable element in DOM
    order (headings keep `ArrowLeft`/`ArrowRight` for collapse/expand).
  - `ArrowUp` / `ArrowDown` on a tile move to the visual row above/below in the same grid, picking
    the tile whose horizontal center (`left + width / 2`) is closest to the current tile's center
    (clamping to the last tile when moving onto a shorter bottom row), or stepping onto the adjacent
    heading/text block when leaving the first/last row of a grid.
  - `Shift+ArrowLeft` / `Shift+ArrowRight` extend selection across adjacent tiles alongside
    `Shift+ArrowUp` / `Shift+ArrowDown`.
  - `Alt+ArrowLeft` / `Alt+ArrowRight` (and `Alt+ArrowUp` / `Alt+ArrowDown`) reorder the focused
    item by one position in file order.
  - `Enter` opens the focused tile's card; `Space` ticks/unticks it; `Home` / `End` jump to the
    first/last navigable item; `Mod+D` duplicates; `Backspace`/`Delete` deletes.
- **Screen readers:** Tiles remain `<li>` items inside `<ul class="princelists-items">` under
  `role="heading"` section dividers. Thumbnail images use `alt=""` (decorative beside the item's
  title) and placeholder icons use `aria-hidden="true"`. Checkboxes keep their accessible label
  (`row.label`), and the pane menu item exposes checked state.

## Not in this design

- **Gallery rendering in embedded `princelists` code blocks.** Kept as rows in v1 **(owner)**.
- **Custom tile size or aspect-ratio settings.** One balanced responsive grid in v1 **(call)**.
- **Image zoom lightbox from gallery tiles.** Clicking a tile opens the item's card, where notes
  and pictures can be viewed and edited (#67 tracks picture zoom separately) **(call)**.

## Video embeds (#628)

Gallery tiles also recognize vault video embeds (`mkv`, `mov`, `mp4`, `ogv`, `webm`) alongside
pictures in reading order. A video thumbnail renders a muted `<video preload="metadata">` element
(with `#t=0.001` so WebKit paints the first frame, no autoplay or controls) and a centered play
badge, falling back to the placeholder on load error.

## Docs to update in the build

- **[AGENTS.md](../../../AGENTS.md):** add this spec to the design list.
- **[README.md](../../../README.md):** mention gallery view in the feature list.
