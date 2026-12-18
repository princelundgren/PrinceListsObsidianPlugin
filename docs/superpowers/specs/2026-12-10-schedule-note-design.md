---
status: live
verified: 2026-12-18
governs: [src/**]
---

# PrinceLists for Obsidian: open the Schedule from a note

A Markdown note with `princelists: schedule` in its frontmatter opens in the Schedule view (#174).
Because it is a real vault file, it can live in any folder beside the lists it gathers, be
bookmarked, linked to from other notes, opened from the file explorer or Quick Switcher, and
highlighted in the file explorer while active **(owner, 2026-12-10)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the maintainer decided it on 2026-12-10; **(call)** means the designer did, and a
builder may revisit it. Step one's rules still hold: only documented Obsidian APIs, no patching
Obsidian's internals, and never re-serializing frontmatter.

## At a glance

- **Frontmatter marker `princelists: schedule` (owner).** A note whose leading YAML frontmatter
  sets `princelists: schedule` opens in the full Schedule view, matching how `princelists: true`
  opens a note in the list view. Reusing the `princelists` key keeps lists (`true`, strict boolean)
  and Schedule notes (`schedule`, string) mutually exclusive and leaves frontmatter open for future
  per-note options (such as a folder or list filter) without changing the marker.
- **Same `ScheduleView`, backed by `FileView` (call).** `ScheduleView` extends Obsidian's
  `FileView` with `allowNoFile = true` instead of `ItemView`. The right-sidebar Schedule keeps
  `file = null` and `navigation = false`; a Schedule note binds `file` to the `TFile` and sets
  `navigation = true`. Bookmarks, file-explorer highlight, wikilinks, Back/Forward history, and
  workspace restore work natively through Obsidian's documented `FileView` lifecycle.
- **Heading matches the note name (owner).** A Schedule note shows `file.basename` in both the tab
  title and the page's top heading (e.g., `Schedule` for `Schedule.md`), updating on rename. The
  sidebar Schedule keeps `Schedule`.
- **Sidebar Schedule stays independent (owner).** The ribbon icon, the **Open schedule** command,
  the list-header Schedule button, and the **Add to sidebar** settings button always reveal or open
  the right-sidebar Schedule (a `ScheduleView` leaf with no attached file). Schedule notes open like
  any other note.
- **Creating a Schedule note (owner).** A **Create schedule note** command (`create-schedule-note`,
  no default hotkey) and a **Schedule note** button in Settings → PrinceLists → Schedule create a
  new note (`Schedule.md`, or `Schedule 1.md`, `Schedule 2.md`, ...) in the configured folder for
  new lists (or Obsidian's default new-note folder) with `princelists: schedule` frontmatter and
  open it in a new tab.

## Marker detection and safety

- **Parsing (call).** `isScheduleMarkerValue(yaml)` in `src/core/frontmatter.ts` returns `true`
  when `yaml` is a non-null, non-array object whose `princelists` property is a string matching
  `schedule` (case-insensitive after trimming). `isScheduleText(text)` in `src/obsidian/marker.ts`
  reads leading frontmatter with `getFrontMatterInfo` and `parseYaml` (as `isListText` does),
  returning `false` on missing frontmatter or invalid YAML.
- **No overlap with lists (call).** `isMarkerValue` checks strict `=== true`, so a Schedule note is
  never collected as a list by the Schedule, calendar sync, or `Turn into note`. `canTurnIntoList`
  returns `false` when `isScheduleMarkerValue` is true so **Turn into list** is not offered on a
  Schedule note.
- **Multiple Schedule notes (call).** Each Schedule note opens in its own `ScheduleView` pane with
  its own filter, selected day, and collapsed groups. Layout grouping (`groupScheduleByList`) and
  appearance settings stay shared across all open Schedule views.

## Opening, switching, and Back history

- **Auto-switch (call).** `registerAutoSwitch` (`src/obsidian/switch.ts`) checks `isListText` and
  then `isScheduleText` on `file-open` and `active-leaf-change`, switching a matching `MarkdownView`
  to `VIEW_TYPE_SCHEDULE` via `openAsSchedule(leaf, file)`. The same `markdownChosen` and
  `switchingTo` maps guard against loops and hold **Open as Markdown** per note and pane.
- **Back history (call).** `ScheduleView.setState` clears `result.history = false` when `this.file`
  is set, matching `PrinceListView.setState`, so Back skips the intermediate Markdown view that
  triggered the auto-switch.
- **Open as Markdown and Open as schedule (call).**
  - When `ScheduleView` has a `file`, its pane (`...`) menu adds **Open as Markdown** and the
    **Open as Markdown** command (`open-as-markdown`) applies to it.
  - When `MarkdownView` shows a note matching `isScheduleText`, its pane/file menu adds **Open as
    schedule** and the **Open as schedule** command (`open-as-schedule`, no default hotkey) switches
    it back to the Schedule view.
- **If the marker is removed (call).** Mirrors `PrinceListView`:
  - **While open** (`metadataCache` `changed` event for `this.file`): switch the pane to Markdown
    via `leaf.setViewState` (not `openAsMarkdown`, so restoring the marker switches back).
  - **On load** (`onLoadFile`, e.g. via Back, Forward, or restore): defer the initial refresh from
    `onOpen` to `setState` so a fallback note never reads vault lists before its marker is checked.
    Stay in the pane, hide the Schedule controls and calendar, clear held lists so the pane does not
    refresh or bring back repeating items, and show the note's name, `"This note isn't a Schedule"`,
    and an **Open as Markdown** button. If the marker returns later, redraw and refresh as the
    Schedule.

## Devices: desktop, tablet, and phone

- **Desktop:** opens in a main workspace tab from the file explorer, bookmarks, wikilinks, Quick
  Switcher, the **Create schedule note** command, or Settings. `Mod+F` filters the Schedule;
  `Escape` clears the selected calendar day; the pane menu offers **Open as Markdown**.
- **Tablet and phone:** opens as a full-screen tab like any note, reusing the Schedule view's
  existing `.princelists-is-mobile` / `.princelists-is-phone` layout, 44 px touch targets, on-screen
  keyboard filter behavior, and heading/button ARIA roles (`role="heading"`, `aria-level="1"`,
  `aria-pressed`). Screen readers announce the note's filename as the level-1 heading and tab title.

## Docs to update

- **[AGENTS.md](../../../AGENTS.md):** mention the Schedule note design in the spec list.
- **[Step two design](2026-10-27-prince-lists-step-2-design.md):** note that the Schedule can also
  open from a vault note (`princelists: schedule`) and list the **Schedule note** setting under
  Settings → Schedule.
- **[README.md](../../../README.md):** mention Schedule notes alongside the Schedule feature.
