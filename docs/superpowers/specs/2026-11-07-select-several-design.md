---
status: live
verified: 2026-12-10
governs: [src/**, styles.css]
tracking: ["#79"]
---

# PrinceLists for Obsidian: selecting several rows

Sorting a list means moving many items under the headings they belong to, adding headings and
moving headings. Today each of those is one row at a time: a long grocery list sorted into kinds
of food takes one drag per item, and a drag from the top to the bottom holds the pointer while
scrolling past every row between. This design selects several items and headings and acts on them
together: drags them as one block, moves them under a heading picked from a list, and ticks, stars,
dates or deletes them (#79). Mobile gets all of it, not a lighter version: sorting a list must be
possible with only a phone at hand **(owner)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the owner decided it on 2026-11-07, and **(owner, 2026-11-11)** after trying
the first build; **(call)** means the designer did, and a builder may revisit it. Step one's rules
still hold: an edit replaces only the lines it concerns, nothing is written in the background, and
only documented Obsidian APIs are used.

**Keys:** Cmd in this design means Obsidian's `Mod` key, which is Ctrl on Windows and Linux.
**Mobile** means phones and tablets (`Platform.isMobile`); a pen on mobile holds to select and drag
like touch, while a mouse or trackpad on a tablet drags and holds to select as on desktop (#126).

## At a glance

- **One way of selecting, on desktop and mobile (owner, 2026-11-11).** Hold a row still for the
  hold time, or pick Select in its menu, to start selecting; on desktop Cmd+click,
  Shift+click, Shift+Up and Shift+Down start it too **(owner)**. While selecting, a tap adds or
  removes a row, and a bar at the bottom holds the actions **(owner)**. On desktop Cmd+click and
  Shift+click select rows, and a plain click ends selecting, as in a file list **(owner,
  2026-11-17)**.
- **Dragging a selected row drags the whole selection** as one block. A selected heading brings its
  section **(owner)**.
- **Move to heading…** sends the selection under a heading picked from a list, with no drag
  **(owner)**.
- **Tick, star, set a date and delete** act on every selected item at once **(owner)**, and each
  shows an Undo message **(owner)**.
- **In the list view and top-level embedded lists (owner, 2026-12-07).** Not in the Schedule, nor
  in a compact nested list inside another item's notes (see
  [embedded list cards](2026-12-06-embedded-list-cards-design.md)). Tags are their own designs
  ([filtering by tag](2026-11-07-tag-filter-design.md) and
  [tagging a selection](2026-11-12-select-tags-design.md)).

## What the selection is

- **Rows and headings,** in the list view and top-level embedded lists. The open card's item counts as selected, as it does
  today ("Selecting and adding" in step one): it is where a range starts.
- **One selected row is enough (owner, 2026-11-11).** Selecting is one mode on desktop and mobile,
  so the bar, the selection's menu and the Undo message act on whatever is selected, one row
  included.
- **A selected heading is its own row (call),** on desktop and mobile alike: its items aren't
  selected with it. It brings its whole section when dragged, as a heading drag does, and the
  actions skip it ("The actions").
- **Only shown rows can be selected (call).** A range skips rows hidden by a collapsed heading,
  hidden archived items, Show starred only and Cmd+F's filter. A selected row that becomes hidden,
  such as by collapsing its heading, a filter, or a tick with "Hide ticked items after" set to at
  once, leaves the selection, so no action reaches a row that can't be seen **(call)**. A selected
  heading still brings its hidden rows when dragged, as a heading drag does.
- **Selected rows are marked in Obsidian's selected-text tint of the accent,** on every platform:
  behind the row the accent at 20% in light mode and 33% in dark, as Obsidian 1.15 defines
  `--text-selection` ([Colors](https://docs.obsidian.md/Reference/CSS+variables/Foundations/Colors)),
  since the file list's selected color, `--nav-item-background-selected`, reads as gray on a
  phone's black background **(owner, 2026-11-17)**. The text keeps a selected file's color,
  `--nav-item-color-selected` ([Navigation](https://docs.obsidian.md/Reference/CSS+variables/Components/Navigation)).
  The tint is built from `--interactive-accent` rather than taken from `--text-selection`, which a
  theme may set to that same text color, leaving a selected row's text unreadable **(call)**. A run
  of selected rows reads as one block, rounded only at its ends **(call)**. The highlight reaches
  into the view's side margin, so it doesn't touch the checkbox **(owner, 2026-11-12)**, by the open
  card's side padding **(call)**. A selected heading's highlight also reaches up into the space
  above it, so it is as tall as a one-line row's, without moving the heading or its collapse arrow
  **(owner, 2026-11-17)**. It is drawn there rather than padded into the heading's margin, which
  collapses with the margin before it and would move the heading **(call)**. The rest of a
  heading's margin, and an untouched block's, still shows as a gap within a run. Checked on the
  Android emulator in Obsidian's default dark theme: selected rows and headings are the accent at
  33%, a selected heading's highlight is 39.9 px tall to a row's 40 px, and the heading and its
  collapse arrow don't move. Assistive technology hears which rows are selected and how many: rows
  hold a checkbox and headings have `role="heading"`, so `aria-selected` alone isn't valid on them,
  and the builder names the pattern used in the pull request **(call)**.
- **It follows its rows through the view's own edits,** as a collapsed heading follows its line
  (step two, "Collapsing a heading"). A change from outside keeps the rows the view can still find
  and drops the rest **(call)**.
- **It's never written to the file and isn't remembered (call).** Closing the list ends it.
- **It ends** with Done, Escape, or removing the last selected row **(call)**, and on desktop with
  a plain click on a row or a heading while no card is open **(owner, 2026-11-17)**. A click or a
  tap on empty space ends it too, while no card is open **(owner, 2026-11-17)**. This replaces
  keeping it there, so that a near miss between rows didn't lose it **(call)**. An open menu or
  dialog, the tag popover included, takes the first Escape, and Escape in a text field is the
  field's **(call)**. Once it ends, a click opens a card again.

## Starting to select

- **Before selecting, a plain click opens the card, as today (owner),** and a click on the
  checkbox or beside it ticks that one item.
- **Holding a row still for the hold time (owner; with a mouse, owner, 2026-11-11).** The row is
  selected as soon as the hold time (`HOLD_MS` in `src/core/touch-drag.ts`) is reached, by touch or
  with a mouse, while the finger or the button is still down **(owner, 2026-11-11)**. A move after
  that drags the selection the hold joined, so a hold that moves one row leaves it selected, with
  the bar showing **(owner, 2026-11-11)**.
  - **The held row shows as selected (owner, 2026-11-12),** not lifted: the lift's outline and
    background hid the highlight until the release.
  - **A pressed row shows at once (owner, 2026-11-18; with a mouse, owner, 2026-12-10),** with the
    lighter background a right-clicked row has while its menu shows, until the hold selects it, the
    pointer moves past the tolerance to scroll or drag, or the press ends, so the long hold has
    feedback from its start. While a card is open, pressing another row does not show the pressed
    highlight **(owner, 2026-12-13)**, since a plain click or tap only closes the open card instead
    of opening that row.
  - **By touch,** the row lifts for the drag once the finger moves it. The release writes nothing
    and is no tap.
  - **With a mouse,** the press stays within the touch's 5 px tolerance until the hold time
    **(call)**. Moving past the tolerance before then selects nothing and starts the pointer drag
    (step one, "Dragging"). The click that follows the release opens no card. Only the main button
    with no modifier counts, and only on a row's or a heading's own area: not on its checkbox or
    the zone beside it, a link, the collapse arrow, a field or inside the open card **(call)**.
- **Select, first in a row's or a heading's menu (owner, 2026-11-11; step one, "Item actions"):**
  the right-click menu **(owner, 2026-11-11)** and the heading menu on mobile **(call)**, but not
  the open card's menus **(owner, 2026-11-17)**, which replaces a card's ⋯ having it **(call)**. It
  starts selecting with that row, or adds it while selecting, and shows only while that row isn't
  selected: a selected row's right-click opens the selection's menu instead **(call)**.
- **Cmd+click adds or removes a row (owner), and Shift+click selects every shown row between the
  anchor and the click (owner);** either starts selecting **(owner, 2026-11-11)**. The anchor is
  the open card's item, or the last row clicked or tapped, or held to start selecting; a
  Shift+click, or a hold while selecting, keeps it **(call)**. A second Shift+click replaces the
  range rather than adding to it, and a Shift+click with no anchor selects that row alone, as
  Cmd+click does **(call)**.
- **Shift+Up and Shift+Down grow or shrink the range from the anchor (owner),** and start selecting
  **(owner, 2026-11-11)**, while the list has focus and no field does; with no anchor they do
  nothing. In a card's title or notes they keep selecting text. Moving between rows with the arrows
  alone, and opening a card from the keyboard, are #125's **(call)**.
- **With a card open,** each of these closes it, and the card's item and the row are both selected
  **(call)**, unless the item is new and empty, which closing its card removes **(call)**. A mouse
  hold closes it once the button is up, or as the drag starts, since a card closing above the row
  can move it from under the button **(call)**. This changes step one's "while a card is open, a
  click outside it only closes it" for these only **(owner)**.

## While selecting

- **A tap on a row or a heading adds or removes it (owner),** and one on a heading doesn't open
  the heading menu. On desktop Cmd+click does that. Shift+click, and holding another row, select
  every shown row between it and the anchor, as a first Shift+click does **(call)**, and a move
  after that hold drags them all. Holding a selected row changes nothing, since it may start
  dragging the selection **(call)**. A click or a tap on a link in a title still opens it
  **(call)**.
- **On desktop a plain click ends selecting and acts as it does before selecting (owner,
  2026-11-17),** as a click in a file list replaces its selection: on an item it opens the card,
  and on a heading it only ends selecting. So a plain click still opens an item while rows are
  selected, and Cmd+click adds one. With a card open it only closes the card (below).
- **Checkboxes keep their look, and only the highlight marks a selected row (owner,
  2026-11-12):** a filled selection circle looked like a ticked box. While selecting, with no card
  open, a plain click or a tap on a selected row's checkbox or beside it ticks every selected item
  if the box was unticked, or unticks them all if it was ticked, with the same Undo message as the
  menu's Tick and Untick, keeping the selection apart from rows a tick hides at once **(owner,
  2026-12-10)**. On an unselected row's checkbox or beside it, a tap keeps selecting that row, and
  on desktop a plain click ends selecting and ticks that item, as a plain click on the row opens it
  **(owner, 2026-11-17)**.
- **A bar replaces the floating "+" at the bottom of the pane:** Done, then Move to, Date, Delete
  and More. On desktop it takes the same place whether or not the floating "+" shows there
  **(call)**.
- **While the tag popover is open,** a click or a tap on a row, a heading, the tag strip or the
  list's title only closes it: it selects nothing and opens nothing
  ([tagging a selection](2026-11-12-select-tags-design.md), "What closes it").
- **While one of the view's menus is open,** a click or a tap in the list only closes it: it selects
  nothing and opens nothing (step one, "Selecting and adding").
- **Right-click on a selected row** opens the selection's menu **(owner)**; on a row outside the
  selection it opens that row's own menu, as today, and leaves the selection **(call)**.
- **Dragging a selected row drags the whole selection** ("Dragging the selection").
- **With a card open,** such as one a row's own menu opened, a click or a tap outside it only closes
  it, as step one's "while a card is open, a click outside it only closes it" says **(owner,
  2026-10-27)**; Cmd+click and Shift+click still select, as in "Starting to select" **(call)**.
- **Cmd+Enter adds the new item where New item below does** ("The actions"), so below the selection
  means one place **(call)**, and selecting ends as its card opens.
- **Cmd+click on a link** in a title still opens it in a new tab, as Obsidian does: the link wins
  over selecting **(call)**.

## The bar

- **Its buttons (owner, 2026-12-10):** Move to opens a menu of the list's headings plus Move to
  list… (or opens Move to list… directly when the list has no headings and other lists exist), and
  Delete deletes, as the menu's entries do. Date opens a small menu of the selection menu's date
  entries, and More one of the rest: Tick and Untick, Tag…, the star entries, New item below, New
  text below, New heading below, Cut, Copy, Paste below and Duplicate, so a mixed selection gets
  both Tick and Untick. Tag… opens the selection's tag popover over the bar
  ([tagging a selection](2026-11-12-select-tags-design.md)). A button whose entries all hide, such
  as Date with only headings selected, is disabled; Move to is disabled while a heading is selected
  or when neither headings nor other lists exist. See
  [move actions and clipboard](2026-12-10-move-and-clipboard-design.md).
- **A press on a button whose menu shows closes the menu (owner, 2026-11-17),** as a second press
  on a menu button does elsewhere; a press on another button opens that one's. Space on the
  focused button closes it too **(owner, 2026-11-17)**. Enter doesn't: Obsidian's open menu takes
  Enter for its highlighted entry before the button hears it, and documents no way around that, so
  Escape closes the menu from the keyboard **(call)**.
- **Move to, Date and More are popup buttons (owner, 2026-12-10):** Date and More keep
  `aria-haspopup="menu"` and `aria-expanded`; Move to uses `aria-haspopup="menu"` with
  `aria-expanded` when the list has headings, and switches to `aria-haspopup="dialog"` (without
  `aria-expanded`) when the list has no headings and clicking it opens the Move to list… picker
  directly.
- **Sized for a finger (owner, 2026-11-11):** each button, Done included, takes at least 48 by 48
  CSS pixels, with at least 8 between them **(call)**. That meets Apple's 44 by 44 points
  ([Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)) and Android's
  48 by 48 dp with 8 between
  ([Touch target size](https://support.google.com/accessibility/android/answer/7101858)).
  More sits apart at the far end, past a divider, after Delete **(owner, 2026-11-17)**. This
  replaces Delete apart past a divider, so a near miss on Date didn't reach it **(call)**. The bar
  is the same on desktop.
- **One row (owner, 2026-11-17):** Done, an ✕ named "Done", comes first, then the actions spread
  across the bar. The bar shows no count: its accessible name says how many rows are selected
  **(call)**. This replaces the count beside Done, and their own row above the actions on a phone
  **(owner, 2026-11-12)**.
- **Icons only where that doesn't fit (owner, 2026-11-12):** in a narrower view, such as a small
  phone or a narrow sidebar, the actions lose their labels, keeping them as tooltips and names, the
  gaps tighten, and the buttons narrow below 48 px rather than spill out of the bar.
- **The width (call),** measured in Obsidian 1.15.1's default theme: the labeled row fits from a
  view 340 px wide. This replaces 275 px for the actions alone and 430 px for one row with the
  count.
- **Done ends selecting,** and so does Delete, New item below, New text below, New heading below or
  removing the last selected row **(call)**. Other actions keep the selection, so several can follow each other.

## Dragging the selection

- **Dragging a selected row drags every selected row (owner);** dragging a row outside the
  selection drags that row alone and ends selecting **(call)**. That is only a mouse drag started
  without a hold: a hold selects its row first, and every touch drag starts with one.
- **What lifts (call):** the row under the pointer or finger, with the number of rows it carries.
  The other selected rows stay in place until the drop redraws the list, as only a heading lifts
  in step two's section drag on mobile.
- **The rows land together at the drop line (owner):** the loose items in file order, then the
  sections in file order **(call)**, from whichever sections they came from. Loose items first
  keeps them out of a moved section.
- **A selected heading brings its whole section (owner),** as a heading drag does. Its items that
  are also selected come once.
- **Where it can drop (call):** a selection of items drops wherever an item drops, before any
  hidden rows after the row above, as step one's drops do. One with a heading in it drops where a
  section drops (step two, "Dragging a heading"): its loose items land at the end of the section
  above, after its hidden rows, so nothing lands in another section's middle.
- **The file (call):** one write moves every selected block's lines as they are. Each moved section
  goes through step two's rule for a section move: if it would change how the rest of the list
  reads, one empty line goes before its heading, and if that doesn't help, nothing is written and a
  message says so. Every block goes through step one's check (`src/core/edit-check.ts`). One Cmd+Z
  puts it all back.

## The actions

- **The selection's menu** opens with a right-click on a selected row ("While selecting"), and the
  bar's Date and More open parts of it ("The bar"). Its Tag…, before the star entries, opens
  the selection's tag popover over the bar
  ([tagging a selection](2026-11-12-select-tags-design.md)).
- **Move to heading… (owner)** opens a menu over the bar's Move to button, as Date and More open
  theirs, from the bar or from the selection's menu. It lists "Top of the list" and then the list's
  headings in order **(owner, 2026-11-17)**. On desktop Obsidian's menu doesn't scroll, so in a list
  with more headings than fit in the window, about 30 in one 800 px tall, the last ones can't be
  reached from Move to; dragging still moves items there **(owner, 2026-11-17)**. This replaces a
  picker in the middle of the screen, Obsidian's `SuggestModal`, that narrowed as you typed
  **(call)**. A pick sends the selected items to the end of that section, after its last item, as
  the background menu's New item places one (step two, "Right-click menus") **(call)**; "Top of the
  list" sends them to the end of the part before the first heading. A heading name used twice shows
  its place, such as "Frozen, 2 of 2" **(call)**. A collapsed target section expands, as step two's
  adding does. It shows only while no heading is selected, and in a list with headings: sections
  reorder by dragging **(call)**. Items under the picked heading that are selected move to the end
  too.
- **Tick and Untick, Add star and Remove star (call)** show by what the selection holds: Tick
  while any selected item is unticked, Untick while any is ticked, both for a mix. Each changes only
  the items that need it. A repeating item is ticked like any other. An item the plugin can't
  repeat is skipped, and a message says how many were.
- **Set date to today, Set date to tomorrow, Set date… and Remove date (call),** as on one item:
  each move puts a valid `⏰` on the new date, keeping its time, and Remove date removes the `⏰`
  too **(owner, 2026-12-01)**. Remove time follows Remove date while any selected item's line has
  a `⏰` PrinceLists reads, and removes it **(owner, 2026-12-01)**. Set date… can't open a card
  for several items, so it opens a `Modal` of its own, titled "Set date" **(call)**, with Today,
  Tomorrow, the date selector's month grid and its time row, without Clear **(owner, 2026-12-02)**
  ([calendar reminders](2026-12-01-calendar-reminders-design.md), "Setting it", which says what
  the time row shows for several items). Choosing a day or a time sets it on every selected item
  and the modal stays open, on every platform, and Undo takes back each choice. It opens on the
  month of the items' date, chosen, when they all have the same one, and else on today's month
  with none **(call)**. This replaces a date input that set the day on choosing it on Android, and
  kept Cancel and Set on iOS and desktop (owner, 2026-11-12).
- **Delete (call)** names what goes, such as "Delete 5 items" or "Delete 4 items and 1 heading". A
  selected heading goes and keeps its items unless they're selected too, as Delete
  heading does.
- **Tick, Star and Date apply to items only (call):** a selected heading ticks, stars and dates
  nothing, and an entry with nothing to act on hides. Tag and Delete act on headings too
  ([tagging a selection](2026-11-12-select-tags-design.md)).
- **One-row entries drop out (call):** Rename heading and Edit in Markdown.
- **New item below and New heading below (owner, 2026-11-17)** add under the selection's last row
  in list order: an item right after a selected item, or first under a selected heading; a heading
  after a selected item, or after a selected heading's section. Selecting ends as the new row opens
  for typing. This replaces their dropping out as one-row entries **(call)**. New text below adds a
  text in the same place as New item below: right after a selected item, or first under a selected
  heading ([text between items](2026-12-02-text-in-lists-design.md)).
- **Duplicate (owner, 2026-11-17)** copies each selected item, with its notes, right below itself,
  in one write. A copy is unticked and drops its done marks **(owner, 2026-11-17)**, and its
  checklist is unticked as a repeat's is **(owner, 2026-11-17)**. It leaves out block ids and Tasks
  `🆔` ids, a sub-task's in its notes too, since each names one block or task **(call)**. A box in a
  quote or callout isn't a sub-task the plugin reads ([notes in one
  editor](2026-10-29-notes-in-one-editor-design.md), "A box in a quote"), so its `🆔` is copied as
  written **(call)**. In the notes a block id goes only where Obsidian reads one, at the end of a
  paragraph or heading, after a space as on an item line. A paragraph's last line keeps its id
  when the line without it would read as a heading's underline or a rule, so the copy reads as the
  item does **(call)**. Its `⛔` fields lose exactly the ids its own `🆔` fields lost, and a `⛔`
  left empty goes, so a copied sub-task isn't blocked by the original's; a `⛔` naming a task
  outside the item stays **(call)**. The ids a `⛔` keeps are written
  as Tasks writes them, joined with `,` **(call)**. The rest of its text is the item's, and a block
  the notes editor draws whole, such as a code block, is copied as it is, inside a quote too. It
  shows only while no heading is selected **(owner, 2026-11-17)**, since a heading's copy right
  below it would take its items. The selection stays on the items, as other actions keep it
  **(call)**.
- **Each action is one write and one Cmd+Z step (call),** and follows step one's "Saving" as a
  one-off action: typing that lands while it waits makes it run once more on the new text.
- **Every group action shows an Undo message (owner),** on desktop and mobile: a move, a drag, a
  tick, a star, a tag, a date, a duplicate **(call)** or a delete. Its button takes the same step
  back as Cmd+Z, as the message after a delete does today. Without it, a phone could never take
  back a mistaken group move, since undo there is otherwise only the message after a delete (step
  one, "Undo").

## Not in this design

Left out on purpose, each for its reason:

- **The Schedule and compact nested lists:** sorting happens in the list itself or in a top-level embedded list **(owner)**.
- **Tags:** their own design, [tagging a selection](2026-11-12-select-tags-design.md).
- **Moving between rows with the arrow keys alone, and Cmd+A:** covered by
  [keyboard navigation](2026-12-06-keyboard-navigation-design.md).

## What the build changes in the other designs

Each in the pull request that makes it untrue:

- **Step one, "Selecting and adding":** a click with Cmd or Shift held, Shift+Up or Shift+Down, a
  hold or Select starts selecting instead of only closing the card; while selecting, a tap
  selects instead of opening a card, Cmd+Enter adds below the selection, and the bar takes the
  floating "+"'s place.
- **Step one, "Ticking":** a click with Cmd or Shift held, or a tap on an unselected row while
  selecting, on the checkbox or beside it selects; a plain click or a tap on a selected row's
  checkbox or beside it ticks or unticks the selection.
- **Step one, "Item actions":** the selection's menu, and Select in an item's and a heading's
  menus; while selecting, a tap on a heading selects it instead of opening the heading menu.
- **Step one, "Dragging" and "Touch on mobile":** a hold that reaches the hold time, by touch or
  with a mouse, starts selecting; a drag of a selected row moves the selection.
- **Step one, "Undo":** "the list's only undo on mobile stays the Undo button after a delete" no
  longer holds: every group action shows one.
- **Step two, "Dragging a heading":** a selection with a heading drops as a section does, and
  while selecting a tap on a heading selects it.
- **Step two, "Collapsing a heading":** while selecting, a tap on a heading selects it;
  Move to heading… expands a collapsed target.
- **AGENTS.md, "Read before working":** links this design.

## Risks to check during the build

1. **A multi-block move, byte for byte:** blocks from different sections, a heading with its
   section plus loose items, a drop between them, a setext heading that needs the empty line, CRLF
   endings and no final newline. Every byte outside the moved lines stays, and edit-check refuses
   what would read differently. Core tests, written first.
   - **Result:** core tests cover each case byte for byte, and a group refuses what a single move
     refuses (`tests/core/group-move.test.ts`).
2. **A date picker without a card:** Set date… for several items needs a date picker opened from a
   menu choice, which may not count as a user action with Native menus on (step one, "Item
   actions"). Find a documented route; if none works, the owner decides.
   - **Result:** the `Modal` above, which draws the date selector's month grid, so no platform
     picker opens. It sets the date on macOS with Native menus off. The phone and tablet checks are
     the calendar reminders design's risk 1. Not checked with Native menus on.
3. **The mobile bar:** it sits above Obsidian's own navigation bar and the on-screen keyboard
   without covering the last rows, on an iPhone, an iPad and Android.
   - **Result:** on Android, the bar sits above the navigation bar and the keyboard, and the last
     row scrolls clear of it; at the bar's 48 px buttons, the clearance was checked again without
     the keyboard. Not checked on an iPhone or an iPad.
4. **The hold on mobile:** that a still hold reaches the view on iOS and Android after Obsidian's
   own `contextmenu` and its haptic, and that the tap after it is still swallowed (step one, "Touch
   on mobile").
   - **Result:** on Android, a held row is selected 505 ms after the press, with the finger still
     down, and a move after it drags the selected row and keeps it selected. No tap follows a long
     press there, so whether the tap after it is swallowed isn't shown. Not checked on an iPhone or
     an iPad.
5. **Android's back gesture** ending selection: only if Obsidian documents a way to hear it;
   otherwise Done alone ends it.
   - **Result:** Obsidian documents no way for a plugin to hear Back, so Done ends selecting. On
     Android, Back shows Obsidian's "Press back again to exit." and the selection stays.
6. **Focus after Cmd+click:** with the card closed, Shift+Up and Shift+Down still reach the view,
   through its `scope`, without making rows focusable ahead of #125.
   - **Result:** the list's scroller takes focus at `tabindex="-1"`, so the keys reach the view
     with no row focusable; checked on macOS, also after switching tabs and back.

7. **Holding with a mouse:** that a press held still on a draggable row, in Obsidian's own
   window, sends `pointerup` and then one `click` without starting the browser's drag, on macOS and
   Windows, and that the click opens no card.
   - **Result:** On macOS, Obsidian 1.14.5, a press held still for 700 ms on a row, sent as DevTools
     input events, gives `pointerdown`, `pointerup` and one `click`, and no `dragstart`, and no card
     opens. The row shows as selected, with no outline, by 0.8 s with the button still down, and a
     move after that starts the browser's drag, which moves the row and keeps it selected. A press
     that moves 20 px before the hold time selects nothing. A hold on a checkbox ticks and one on a
     link opens it. Not checked on Windows, nor with a physical mouse.
8. **The bar on desktop:** that it sits at the bottom of a narrow pane, a split pane and a pop-out
   window without covering the last rows or the status bar.
   - **Result:** on macOS, in a 327 px pane at the window's right edge, under the status bar, the
     bar is 295 px wide, inside the pane, with its bottom 17 px above the status bar's top. In a
     429-row list scrolled to the end, the last row ends above the bar. In panes from 340 px down
     to 200 px, every action stays inside the bar.

## Order (call)

1. Core: moving several blocks in one write, and the actions over several items, with tests.
2. Desktop: the selection, Cmd+click, Shift+click and Shift+arrows, and how selected rows look.
3. Desktop: dragging the selection.
4. The selection's menu, Move to heading… included.
5. Mobile: hold to start, taps, the bar, and dragging.
6. The bar sized for a finger, and how selected rows look.
7. One way of selecting on desktop: the mode, the bar there, and one selected row as a group.
8. Starting by holding with a mouse, and Select in the menus.
