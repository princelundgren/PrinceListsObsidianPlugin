---
status: live
verified: 2026-12-06
governs: [src/**, styles.css]
---

# PrinceLists for Obsidian: a calendar in the Schedule view

A compact month calendar sits above the Schedule list by default so you can scan a month at a glance
and tap a day to focus on that day's items. Without a day selected, the list below shows three
overview groups: `Overdue` (hidden when empty), `Today` and `Upcoming` **(owner, 2026-12-06)**.

**How decisions are marked:** as in the [step one design](2026-10-20-prince-lists-design.md).
**(owner)** means the owner decided it on 2026-12-06; **(call)** means the designer did, and a
builder may revisit it. Step one's rules still hold: only documented Obsidian APIs, Obsidian's CSS
variables and no `:has()`.

## At a glance

- **Always-visible compact calendar above the list (owner).** A month grid sits above the Schedule
  list by default, fitting both a narrow sidebar and a phone, with no toggle button in the title
  row.
- **Three overview groups by default (owner).** With no day selected and no filter active, the list
  shows `Overdue` (hidden when empty), `Today` (with today's localized weekday, date and year
  beside it) and `Upcoming` (both shown whenever the vault has at least one dated item, with a
  quiet empty hint when one has no items). Each non-empty group shows its item count muted at the
  heading's end, including while collapsed.
- **Tapping a day filters the list below to that day (owner).** Tapping the selected day again,
  or clicking **Show all** beside the day's heading, clears the filter and brings back the overview
  groups.
- **Compact dots in each day cell (owner).** A day with dated items shows one small dot colored
  with the Appearance date colors (overdue, today, upcoming), so the grid stays clean in a narrow
  sidebar and on a phone.
- **View, filter, tick and open only in v1 (owner).** Rows under the calendar behave just as they
  do in the Schedule today; rescheduling by dragging onto a day and adding items from a day stay
  out of v1.

## Layout and controls

- **Always shown, no toggle button (owner).** The calendar mounts directly in the Schedule view
  with no title-row toggle and no persisted show/hide setting. The selected day is view-only state
  and resets when the Schedule closes.
- **Reuses `MonthGrid` (call).** The calendar builds on `src/core/month-grid.ts` and
  `src/view/month-grid.ts`: locale-aware first weekday, six fixed weeks, `‹` / `›` month stepping,
  and clicking the month title to pick any month or year.
- **Today jump (call).** While the grid shows a month other than today's (or while picking a
  month), a quiet **Today** button in the calendar header jumps the grid back to today's month
  without forcing a day selection.
- **Placement relative to Find and tags (call).** The Find field stays directly under the title
  row, the calendar sits right below it, and the tag strip and rows follow below the calendar.

## Day dots and Appearance colors

- **Dots follow the active Schedule filters (call).** Only items that pass the current Find query,
  `Show starred only`, and lit tags contribute to dots, so filtering by `#work` or starred items
  immediately shows which days match.
- **One dot per day with items (call).** Keeping one dot per cell prevents crowding in a 280 px
  sidebar or on a phone.
- **Color mapping (owner, call for `'none'` fallback).**
  - A day with at least one open item takes `dayColor(day, today, false, colors)`: `overdueColor`
    for days before `today`, `todayColor` for `today`, and `upcomingColor` for days after `today`.
  - When the chosen Appearance color is `'none'` (the default), an open-item dot uses
    `var(--text-muted)` so it stays clearly visible without hard-coding a color.
  - A day whose only unarchived items are already ticked shows a fainter dot (`var(--text-faint)`).
  - On the selected day cell (`aria-selected="true"`), the dot uses `var(--text-on-accent)` so it
    stays legible on the accent background.

## Filtering by a selected day

- **Exact day match (call).** Selecting a day shows only items whose `⏳` date equals that day.
  Overdue items sit on their own past dates in the calendar, so selecting `today` shows today's
  items rather than pulling past days under today; clearing the selection returns to the overview
  groups (`Overdue`, `Today`, `Upcoming`).
- **Day heading and clear action (owner, 2026-12-06).** While a day is selected, the overview groups are
  replaced by one heading for that day (`Today`, `Tomorrow` or `Yesterday` with the localized
  weekday, date and year beside it, or the localized weekday, date and year, e.g.,
  `Fri, 25 Dec 2026`) with a **Show all** button at the end of the heading row. Rows under a
  selected day omit the redundant day label while keeping any reminder time and repeat icon.
- **Respects `Sort by date` vs. grouped by list (call).** Under the selected day's heading, items
  are grouped by list when `groupScheduleByList` is on, or shown in time/list order with their
  list name when `Sort by date` is on.
- **Empty selected day (call).** Shows `"No items on this day."` when the day has no unarchived
  items, or `"No items match"` when active Find/tag/star filters hide items on that day.
- **Midnight rollover (call).** When the window returns on a new day, the calendar updates its
  `today` marker and re-evaluates dot colors and labels.

## Every device

- **Desktop:** Fits inside the narrow right sidebar and centers cleanly within `.princelists-sizer`
  in a wide pane (max-width capped so cells stay compact rather than stretching across a wide
  monitor). Hover highlights cells; `:focus-visible` outlines the focused day.
- **Tablet:** Uses `princelists-is-mobile` sizing (44 px day cells and 44 px header buttons).
  Works with touch, pen, mouse and external keyboard.
- **Phone:** Full width inside `.princelists-sizer` with 44 px touch targets and no horizontal
  overflow. Tapping a day filters the list below without opening the on-screen keyboard.
- **Keyboard:** Tab reaches `‹` / month title / `Today` / `›`, and the grid.
  Inside the grid, `Arrow*`, `Home`, `End`, `PageUp`, `PageDown`, `Shift+PageUp`, `Shift+PageDown`
  move focus, and `Enter` or `Space` selects or deselects the focused day. Pressing `Escape` while
  the Schedule has focus (and Find is closed) clears the selected day.
- **Screen readers:** Preserves `MonthGrid`'s `role="grid"`, `role="gridcell"`, `aria-selected`,
  `aria-current="date"`, and `aria-live="polite"` month title. Dots are `aria-hidden="true"`. Each
  day cell with items appends its count to `aria-label` (for example,
  `"Monday, December 7, 2026, 2 items"` or `"1 item"`).

## Not in this design

- **Dragging items onto a calendar day to reschedule.** Kept out of v1 **(owner)**.
- **Adding a new item from a calendar day.** Kept out of v1 **(owner)**.
- **Side-by-side split layout in wide panes or inline item titles inside day cells.** Kept out of
  v1 **(owner)**.

## Docs to update in the build

- **[Step two](2026-10-27-prince-lists-step-2-design.md), "When and the Schedule view":** note the
  calendar and the `Overdue` / `Today` / `Upcoming` groups and link here.
- **[AGENTS.md](../../../AGENTS.md):** add this spec to the design list.
- **[README.md](../../../README.md):** mention the Schedule's calendar in the Schedule feature
  bullet.
