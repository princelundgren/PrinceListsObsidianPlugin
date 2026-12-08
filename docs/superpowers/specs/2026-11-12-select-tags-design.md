---
status: live
governs: [src/**, styles.css]
verified: 2026-12-02
tracking: ["#361", "#443", "#450"]
---

# PrinceLists for Obsidian: tagging a selection

A list kept as a standing catalog, such as the food a household usually buys, gets tags by where
things go: `#pantry`, `#fridge`, `#freezer`. The tag strip then shows one place at a time. Items
are added without a tag and tagged later, many at once. Today each needs its card opened. This
design adds and removes a tag on every selected item at once (#361), on desktop and on a phone,
since a list must be manageable with only a phone at hand **(owner)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the owner decided it on 2026-11-12; **(call)** means the designer did, and a
builder may revisit it. #361 asked for Add tag… and Remove tag as two menu entries; the owner chose
one popover instead, after seeing both as mockups. It builds on
[selecting several rows](2026-11-07-select-several-design.md) (the bar, the selection's menu, the
Undo message) and [filtering by tag](2026-11-07-tag-filter-design.md) (what a tag is, the card's
tag field, `addTag` and `removeTag`). Their rules hold unless this design says otherwise.

## At a glance

- **Tag… in the selection bar's More menu (owner, 2026-11-17).** This replaces a Tag button in the
  bar beside Star and Date **(owner)** ("The bar's Tag button").
- **Tag… opens a tag popover,** with a field like the one the open card's tag button opens. This
  replaces one press of the bar's own Tag button opening it, with no menu first **(owner)**. It
  shows the tags the selected items and headings carry, each with a × that takes it off them all,
  and a field that suggests the list's tags and `New tag: #<tag>`.
- **A pick gives the tag to every selected item that lacks it (owner),** and heading **(owner,
  2026-11-16)**, in one write with an Undo message **(owner)**. The popover closes and the selection
  stays **(owner)**.
- **On desktop, the selection's menu gets Tag… (call),** which opens the same popover.

## The bar's Tag button

- **Gone from the bar (owner, 2026-11-17):** Tag… is an entry of the bar's More menu, after Tick and
  Untick, and More is the bar's last button, past a divider after Delete ([selecting several
  rows](2026-11-07-select-several-design.md), "The bar"). This replaces a Tag button between Tick
  and Star **(owner, #450)**, with the `tag` icon and the label "Tag".
- **Tag… shows while any item or heading is selected (owner, 2026-11-16),** since a heading's tag
  counts for its items ([inherited tags](2026-11-15-inherited-tags-design.md)).
- **The bar's widths** are in selecting several rows, "The bar", for its four buttons. This
  replaces labels down to a 390 px view **(owner)** and one row from 542 px **(call)**, for six.
- **A screen reader (call):** the popover has `role="dialog"`, named "Tag the selection". More has
  `aria-haspopup="menu"`, as Date has.

## The popover

- **The plugin's own element, as the card's repeat popover is (call),** for the reasons in
  [filtering by tag](2026-11-07-tag-filter-design.md) ("The card's repeat popover is the plugin's
  own element" and "The selection's, a heading's and the list's tag popovers stay popovers"):
  the card's border and shadow variables, at `--layer-popover`. The bar is on the view's
  container, outside the content element that the card's tag field and repeat popover listen on, so
  this one needs focus, Escape and outside-press handling of its own. A heading's and the list's
  popovers share it ([tag from menus](2026-11-16-tag-from-menus-design.md)).
- **Over the whole bar (owner, 2026-12-02),** as wide as it, with its corners, above it by its
  padding, so it reads as part of the bar. This replaces sitting above More, right-aligned with
  it and 16em wide **(call)**, which looked tacked on at the bar's end. A heading's and the list's
  popovers keep their own 16em width, against their anchor's end.
- **First, the selection's tags (owner):** a chip per tag in the selected items' tails and at the
  end of the selected headings' text, as a heading's Tag… shows them **(call)**, each with a ×. A
  tag only some carry shows how many, as `#pantry 2 of 5` **(owner)**; one all carry shows as
  `#pantry` **(call)**. The rest is **(call)**: chips in the strip's order, which holds every shown
  item's tags; the count is of selected items and headings together; the × is named "Remove
  #pantry", since the card's "Remove tag" has its item beside it; tags that differ only in letter
  case are one chip, spelled as the strip spells it, and its × removes every spelling, as
  `removeTag` does; with no tag among them, no chips show.
- **Then the field (owner),** the card's `AbstractInputSuggest`. The rest is **(call)**: it is
  focused on open, so a phone's keyboard comes up; it suggests the list's tags in the strip's
  order, as the card's does, less those every selected row already carries: an item on its line
  (in its title or its tail) or inherited from its list or heading, a heading in its text or from
  the list, then `New tag: #<tag>` for a typed tag the list lacks. A tag only some items
  have stays, since picking it gives it to the rest.
- **Obsidian's suggestions** open in the page's body at z-index 60, above the popover, and may
  cover the bar while they show **(call)**: the bar is not in use then. On Android with the
  keyboard up they open under the field, above the keyboard, and a tap on one adds the tag
  (checked on Android).
- **A pick (owner)** adds the tag with `addTag` to each selected item, which leaves an item that has
  it, in its title or its tail, as it is, and to each selected heading as its Tag… does **(call)**.
  The popover closes **(owner)** and focus goes to the list, as after a popover a row's menu opened
  **(call)**.
- **A × (owner)** takes the tag off each selected item's tail with `removeTag`, and off the end of
  each selected heading's text as its Tag… does **(call)**. The popover closes,
  as after a pick **(call)**: one action, one message, and the chips never show a count from before
  the write.
- **The selection stays (owner),** as after the bar's other actions, so a star or a date can follow.
- **What closes it (call):**
  - Escape, once Obsidian's suggestions have taken the first one while they show, as on the card.
    Focus goes to More, so the keyboard stays at the bar **(owner, 2026-11-17)**.
  - A press anywhere else in the view, on a row, the tag strip or the list's title, which does
    nothing else: it neither selects nor unselects a row, nor opens a card nor lights a tag, so a
    near miss doesn't change what the next pick reaches. Focus leaves the field before the press's
    click arrives, so that click must be held back.
  - A press on a bar button, which then does what it does: Done ends selecting, More opens its
    menu.
  - Any change to the selection, such as an outside change dropping a row or a ticked row hiding,
    so the chips and the next pick never describe rows that left. A change to a selected row's
    text closes it too, such as Cmd+Z in the empty field undoing the list's last edit, or an outside
    edit, so the chips never show tags from before it.

## The selection's menu

- **Tag… (owner, #450),** before the star entries, opens the popover over the bar, so
  desktop has one way to tag a selection whether it starts from the menu or the bar. It shows while
  any item or heading is selected. The selection's menu is desktop only, as today; the bar's More
  menu has the same Tag….

## The write and the message

- **One write and one Cmd+Z step (call),** through the selection's group action, as a star is
  ("Each action is one write"). Lines are read when the write runs, so an edit from outside since
  the popover opened is respected: an item that gained the tag is left as it is.
- **The Undo message (owner)** says what changed, as the other group actions do: `#pantry added
  to 3 items.`, `#pantry removed from 5 items.`, `#work added to 2 items and 1 heading.` and
  `#work removed from 2 headings.` **(call: the wording)**, counting only the rows the write
  changed. A write that would change nothing writes nothing and says nothing **(call)**, unless
  a heading refused it ("Headings" below).
- **A tag in a title (call)** isn't a chip, as on the card, and × leaves it. An item with the tag
  only in its title counts as having it when adding, as `addTag` does, so a pick can change fewer
  items than the chip's count suggests; the message says how many it did.
- **Headings (owner, 2026-11-16)** get the tag in their text, with Tag…'s edit ([tag from
  menus](2026-11-16-tag-from-menus-design.md)). A heading that Tag… would refuse (a × leaving it
  with no text, or a result that wouldn't read back as the heading) is left as it is, and the rest
  still change **(call)**. When that leaves nothing to write, Rename heading's message says why, as
  the heading's own Tag… does **(owner, #450)**. A heading and its items both selected each get the
  tag in their own text, as selected **(call)**.

## Not in this design

- **A No tag choice in the tag strip:** #383 **(owner)**, in [filtering by tag](2026-11-07-tag-filter-design.md), "No tag".
- **Renaming a tag across the list.**
- **The list's own tags:** Tag list… in the list's menu
  ([tag from menus](2026-11-16-tag-from-menus-design.md)).
- **The Schedule and compact nested lists:** selecting is in the list view and top-level embedded lists (owner).

## What it changes elsewhere

- **Selecting several rows:**
  - "At a glance": "Tags are their own design" points here as well.
  - "What the selection is", how it ends: the tag popover, like a menu or dialog, takes the first
    Escape.
  - "While selecting": while the tag popover is open, a press on a row only closes it.
  - "The bar": the buttons line names Tag, and the widths follow this design.
  - "The actions": the selection's menu gets Tag…, and the Undo message line names a tag change.
  - "Not in this design": "Tags: their own design" points here.
- **Filtering by tag:** the tag popover has a second home, at the selection bar.
- **AGENTS.md, "Read before working":** names this design beside the other two.
