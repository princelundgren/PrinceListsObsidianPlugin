# Reminder field Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give an item's date a time of its own, `⏰ YYYY-MM-DD HH:mm` in its line, set with "Add
time" in a date selector that opens from the card's When; show it on rows and in the Schedule,
order the Schedule's days by it, and keep it on the item's date. Nothing here talks to a calendar.

**Architecture:** `src/core/reminder.ts` reads and writes the field; `parseItemLine` peels `⏰` off
with the Tasks fields, so every title leaves it out and every edit that keeps the tail keeps it.
Rows and Schedule items gain `reminder`, which the view draws after the date with Lucide's `bell`.
The default hour joins the settings and travels to the views with the overdue look, whose change
already redraws every list, block and Schedule. Setting the date from the card, the item's menu or
a selection moves the `⏰` to it, and removing the date removes it. The card's When opens a date
selector, a popover on desktop and a modal on a phone, as the repeat button does
(`card-repeat.ts`). The
calendar (plan 3, written after `2026-12-01-calendar-risk-checks.md`) adds the alerts, at the
`⏰`'s time or the default hour for every dated item, the card's notes on them (a past time, the
calendar off, a list from outside the vault), and what a ticked repeating item asks the calendar
for. Until it lands, the maintainer decides whether these tasks go out in a release; the README's
feature list gains "Add time" in the release that ships it. Tasks 1 to 4 touch neither the network
nor a phone's picker, so they don't wait for the risk checks. Task 5 starts once
`2026-12-01-calendar-risk-checks.md` has recorded how the date selector's inputs behave on both
phones (risk 1), and builds on what it found.

**Tech Stack:** TypeScript, the Obsidian API, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-calendar-reminders-design.md`, "The reminder in the
line", "Setting it", "Reminder times elsewhere", and "Privacy and security"'s list of docs the
build changes.

## Global Constraints

- **The field:** `⏰`, an optional U+FE0F, spaces as after Tasks' date signifiers (none read too),
  `YYYY-MM-DD`, then optionally a space and `HH:mm`, 24-hour. PrinceLists always writes the time,
  on the item's date; a move keeps a hand-written date-only field date-only. A date or time that
  doesn't exist is no reminder. Only the first `⏰` field counts.
- **Where a new one goes:** after the title, its `🔚` and its `✔` marks, at the start of the
  trailing fields. One already in the line is replaced where it is.
- **Never rewrite a list file:** an edit of the reminder replaces only that field; every other
  byte of the line stays (AGENTS.md).
- **The default hour is `09:00`,** kept in `data.json` as `defaultReminderTime`.
- **Times show in the language of the date labels,** `getLanguage()`, through
  `Intl.DateTimeFormat` with `{ hour: 'numeric', minute: '2-digit' }`: `9:00` in German or
  Swedish, `9:00 AM` in English.
- **Specs:** a task that changes a spec sets its header's `verified` to the day it compared the
  spec with the code.
- **Icons:** Lucide's `bell` through `setIcon`. Colors: Obsidian's CSS variables only. No `:has()`.
- **No network requests** and no new dependencies in this plan.
- **Interface text in sentence case.**

## Review Focus

1. A line someone wrote by hand or that Tasks wrote, with `⏰` between Tasks fields or tags, or
   after a block ID's place: it reads as the reminder, shows, and an edit replaces it where it
   stands (Task 1's `reminderOf` and `setReminder` tests).
2. A `⏰` with an impossible date or time (`2026-02-30`, `25:99`, `9:00`), or a second `⏰`: no
   time shows, and an edit writes over the first and removes the rest (Task 1).
3. Ticking, unticking, starring, tagging and retitling an item with a reminder keep its `⏰` byte
   for byte (Task 1's "keeps the field" tests).
4. The date selector on a phone: its date input opens the platform's picker from inside the
   modal, and "Add time" then the time input set the time (Task 5, by hand).
5. A When moved across a month's or year's end, or removed: the `⏰` lands on the new date with
   its time, or goes (Task 3's `moveWhen` and `removeWhen` tests).

---

### Task 1: Read the reminder and show it on rows

**Files:**
- Create: `src/core/reminder.ts`
- Modify: `src/core/item-line.ts` (`TRAILING_FIELDS`), `src/core/display.ts` (`ItemRow`,
  `itemMatches`), `src/core/overdue.ts` (`OverdueStyle` and its doc comment),
  `src/obsidian/overdue-look.ts` (its doc comment), `src/main.ts` (the look's
  `defaultReminderTime`, the constant until Task 4), `src/view/row-marks.ts`,
  `src/view/render-list.ts` (`buildRow`, `takeRow`'s key), `styles.css`
- Modify: `docs/superpowers/specs/2026-12-01-calendar-reminders-design.md` (header `status:
  building`, `governs: [src/**, styles.css]`),
  `docs/superpowers/specs/2026-10-27-prince-lists-step-2-design.md`
  (the order of fields on a line gains `⏰`; Find matches `⏰` as written; a row shows the bell and
  time), `docs/superpowers/specs/2026-11-13-repeating-items-design.md` ("The order on a line with
  everything" gains `⏰` between the `✔` marks and the Tasks fields),
  `docs/superpowers/specs/2026-10-20-prince-lists-design.md` and `AGENTS.md` (calendar reminders
  are being built, no longer "not built yet")
- Test: `tests/core/reminder.test.ts`, `tests/core/item-line.test.ts`, `tests/core/display.test.ts`
  (its `row()` helper gains `reminder: null`)

**Interfaces:**
- Produces, in `src/core/reminder.ts`:
  - `interface Reminder { day: string; time: string | null }`: the day as `YYYY-MM-DD`, the time
    as `HH:mm`, or null for a date-only field.
  - `DEFAULT_REMINDER_TIME = '09:00'`
  - `reminderOf(line: string): Reminder | null`: the first `⏰` field in the tail, or null when
    there is none or it doesn't exist.
  - `setReminder(line: string, reminder: Reminder | null): string`: replaces the first `⏰` field
    in place and removes any other; adds one, followed by a space, at the start of the trailing
    fields when there is none; null removes them all. A removal follows `removeTag`'s rule: a
    field takes the whitespace before it, a field glued to the next leaves that whitespace, and the
    line's first content takes the whitespace after it instead.
  - `reminderText(reminder: Reminder): string`: the value as the file writes it,
    `2026-12-04 09:00` or `2026-12-04`.
  - `timeOf(reminder: Reminder, defaultTime: string): string`: its time, or `defaultTime`.
  - `formatTime(time: string, language: string): string`
  - `reminderLabel(reminder: Reminder, when: string | null, today: string, language: string, defaultTime: string): string`:
    the time alone when the reminder is on the When's day, else `dayLabel` of its day, a space and
    the time.
- Produces: `ItemRow.reminder: Reminder | null`; `OverdueStyle.defaultReminderTime: string`;
  `addReminder(rowEl: HTMLElement, reminder: Reminder, when: string | null, today: string, defaultTime: string): void`
  in `src/view/row-marks.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/core/reminder.test.ts
describe('reminderOf', () => {
	test.each<[string, Reminder]>([
		['- [ ] a ⏰ 2026-12-04 09:00', { day: '2026-12-04', time: '09:00' }],
		['- [ ] a ⏰️ 2026-12-04 09:00 ⏳ 2026-12-04', { day: '2026-12-04', time: '09:00' }],
		['- [ ] a ⏰ 2026-12-04', { day: '2026-12-04', time: null }],
		['- [ ] a 📅 2026-12-04 ⏰ 2026-12-03 18:00 #shop ^id', { day: '2026-12-03', time: '18:00' }],
		['- [x] Water 🔚 3x ✔ 2026-12-01 08:10 ⏰ 2026-12-02 09:00 🔁 every day ⏳ 2026-12-02', { day: '2026-12-02', time: '09:00' }],
		['- [ ] a ⏰ 2026-12-04 09:00 ⏰ 2026-12-05 10:00', { day: '2026-12-04', time: '09:00' }],
		['- [ ] a ^id ⏰ 2026-12-04 09:00', { day: '2026-12-04', time: '09:00' }],
		['- [ ] a ⏳ 2026-12-04⏰ 2026-12-04 09:00', { day: '2026-12-04', time: '09:00' }],
	])('reads %s', (line, reminder) => expect(reminderOf(line)).toEqual(reminder));
	test('a glued reminder keeps the When before it from reading', () =>
		expect(whenOf('- [ ] a ⏳ 2026-12-04⏰ 2026-12-04 09:00')).toBeNull());
	test.each(['- [ ] a', '- [ ] a ⏰ 2026-02-30 09:00', '- [ ] a ⏰ 2026-12-04 25:99', '- [ ] a ⏰ 2026-12-04 9:00', '- [ ] a ⏰ 2026-02-30 09:00 ⏰ 2026-12-04 09:00', 'a ⏰ 2026-12-04'])(
		'finds none in %s', (line) => expect(reminderOf(line)).toBeNull());
});

describe('setReminder', () => {
	const at = { day: '2026-12-04', time: '09:00' };
	test.each<[string, Reminder | null, string]>([
		['- [ ] a', at, '- [ ] a ⏰ 2026-12-04 09:00'],
		['- [ ] ', at, '- [ ] ⏰ 2026-12-04 09:00'],
		['- [ ] a ^id', at, '- [ ] a ⏰ 2026-12-04 09:00 ^id'],
		['- [ ] a  ', at, '- [ ] a ⏰ 2026-12-04 09:00  '],
		['- [ ] a ⏳ 2026-12-04 #shop ^id', at, '- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04 #shop ^id'],
		['- [x] Water 🔚 3x ✔ 2026-12-01 08:10 🔁 every day ⏳ 2026-12-02', at, '- [x] Water 🔚 3x ✔ 2026-12-01 08:10 ⏰ 2026-12-04 09:00 🔁 every day ⏳ 2026-12-02'],
		['- [ ] a 📅 2026-12-04 ⏰ 2026-12-03 18:00 #shop', at, '- [ ] a 📅 2026-12-04 ⏰ 2026-12-04 09:00 #shop'],
		['- [ ] a ⏰ 2026-02-30 09:00 ⏰ 2026-12-05 10:00', at, '- [ ] a ⏰ 2026-12-04 09:00'],
		['- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04', null, '- [ ] a ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-12-04 09:00', null, '- [ ] a'],
		['- [ ] ⏳ 2026-12-04', at, '- [ ] ⏰ 2026-12-04 09:00 ⏳ 2026-12-04'],
		['- [ ] ⏰ 2026-12-04 09:00 ⏳ 2026-12-04', null, '- [ ] ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-12-04 09:00⏳ 2026-12-04', null, '- [ ] a ⏳ 2026-12-04'],
		['- [ ] a ^id ⏰ 2026-12-03 18:00', at, '- [ ] a ^id ⏰ 2026-12-04 09:00'],
	])('%s with %o', (line, reminder, written) => expect(setReminder(line, reminder)).toBe(written));
});

describe('reminderLabel', () => {
	const today = '2026-12-01';
	test('the time alone on the When', () => expect(reminderLabel({ day: '2026-12-04', time: '18:05' }, '2026-12-04', today, 'en-GB', '09:00')).toBe('18:05'));
	test('the default time for a date', () => expect(reminderLabel({ day: '2026-12-04', time: null }, '2026-12-04', today, 'de', '09:00')).toBe('9:00'));
	test('the day too on another day', () => expect(reminderLabel({ day: '2026-12-02', time: '18:05' }, '2026-12-04', today, 'en-GB', '09:00')).toBe('Tomorrow 18:05'));
	test('the day with no When', () => expect(reminderLabel({ day: '2026-12-03', time: '18:05' }, null, today, 'en-GB', '09:00')).toBe('Thursday 18:05'));
});

describe('a line with a reminder keeps the field', () => {
	const line = '- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04';
	test('through a tick and an untick', () => {
		const ticked = tickLine(line, new Date(2026, 11, 1, 8, 10));
		expect(ticked).toBe('- [x] a ✔ 2026-12-01 08:10 ⏰ 2026-12-04 09:00 ⏳ 2026-12-04');
		expect(untickLine(ticked)).toBe(line);
	});
	test('through a star', () => expect(setStar(line, true)).toBe('- [ ] a ⭐ ⏰ 2026-12-04 09:00 ⏳ 2026-12-04'));
	test('through a new title', () => expect(setTitleKeepingStar(line, 'b')).toBe('- [ ] b ⏰ 2026-12-04 09:00 ⏳ 2026-12-04'));
	test('through adding and removing a tag', () => {
		const tagged = addTag(line, 'shop');
		expect(tagged).toBe('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04 #shop');
		expect(removeTag(tagged, 'shop')).toBe(line);
	});
});
```

  In `tests/core/item-line.test.ts`: `parseItemLine('- [ ] Call ⏰ 2026-12-04 09:00 📅 2026-12-04')`
  has title `Call` and tail ` ⏰ 2026-12-04 09:00 📅 2026-12-04`. In `tests/core/display.test.ts`:
  `itemRow` gives `reminder` `{ day: '2026-12-04', time: '09:00' }` for the line above, and a list
  with `- [ ] Call ⏰ 2026-12-04 09:00` shows that row for `containing('2026-12-04 09')`, as the
  file's other Find tests build their filter, and not for `containing('2026-12-05')`.

- [ ] **Step 2: Run them to see them fail**

  Run: `npx vitest run tests/core/reminder.test.ts tests/core/item-line.test.ts tests/core/display.test.ts`
  Expected: FAIL, `reminder.ts` not found.

- [ ] **Step 3: Implement**
  - `TRAILING_FIELDS` gains `⏰${VS16} *\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?$`, next to the date
    fields; `TASKS_SIGNIFIERS` stays Tasks' own. Its comment says PrinceLists peels `⏰` and Tasks
    doesn't, so `FIELD_END` doesn't end a field at a glued `⏰`: in a hand-written
    `⏳ 2026-12-04⏰ 2026-12-04 09:00` the reminder reads and the When doesn't.
  - `reminderOf` and `setReminder` read the fields with `splitTail` and `tailFields`, as
    `setWhen` and `repeatSpan` do. A day exists by `isRealDay`; a time by hours below 24 and minutes
    below 60.
  - `formatTime` formats the time on 1970-01-01 in UTC, so no time zone shifts it.
  - `itemMatches` also tries `whenMatches` on `reminderText` of the row's reminder.
  - `addReminder` adds `princelists-reminder` after the row's `.princelists-when`, or at the
    row's end with none: a `bell` icon with `aria-hidden`, the label with `aria-hidden`, and a
    `princelists-spoken` span reading "Reminder " and the label, as `addWhen` speaks its day.
    `styles.css` styles it as `.princelists-when` without the day colors. `buildRow` calls it
    after `addRepeat`, so a row with no When shows the repeat icon, then the bell.
  - `takeRow`'s key holds today and the style whenever the row has a When or a reminder.
  - The look in `src/main.ts` passes `defaultReminderTime: DEFAULT_REMINDER_TIME`.

- [ ] **Step 4: Run the tests to see them pass, then the whole suite**

  Run: `npx vitest run tests/core/reminder.test.ts tests/core/item-line.test.ts tests/core/display.test.ts`, then `npm test`
  Expected: PASS. The only other test change is `row()` in `display.test.ts` gaining
  `reminder: null`.

- [ ] **Step 5: Check by hand**

  In a demo vault copy, add `⏰ <tomorrow> 18:00` to an item with a When of tomorrow, and to one
  with none. Expected in English: `Tomorrow 🔔 6:00 PM` (the bell as an icon) and
  `🔔 Tomorrow 6:00 PM`; in a 24-hour language such as German, `18:00`. Find with `18:00` shows
  both.

- [ ] **Step 6: Commit and open the pull request**

  `npm run lint`, `npm run build`, `npm test` and `node scripts/check-docs.mjs` pass. Commit
  "Read an item's reminder and show its time on rows".

### Task 2: The Schedule shows the reminder and orders a day by it

**Files:**
- Modify: `src/core/schedule.ts` (`ScheduledItem`, `datedItems`, `inScheduleOrder`,
  `groupSchedule`, `shownSchedule`, `scheduleStripTags`, `matchesSchedule`),
  `src/view/schedule-row.ts`, `src/view/schedule-view.ts`
- Modify: `docs/superpowers/specs/2026-10-27-prince-lists-step-2-design.md` (the Schedule's order
  within a day and a list's group)
- Test: `tests/core/schedule.test.ts` (its `ScheduledItem` helpers gain `reminder: null`)

**Interfaces:**
- Consumes: `Reminder`, `reminderOf`, `timeOf`, `reminderText`, `addReminder` (Task 1).
- Produces: `ScheduledItem.reminder: Reminder | null`;
  `groupSchedule(items, today, defaultTime: string)`,
  `shownSchedule(items, today, filter, collapsed, defaultTime: string)`,
  `scheduleStripTags(items, lit, defaultTime: string)`: each sorts with `defaultTime` for a
  date-only reminder.

- [ ] **Step 1: Write the failing tests**

```ts
describe('a day in reminder order', () => {
	const text = ['- [ ] b ⏳ 2026-12-02', '- [ ] a ⏳ 2026-12-02 ⏰ 2026-12-02 18:00', '- [ ] c ⏰ 2026-12-02 ⏳ 2026-12-02', '- [ ] d ⏰ 2026-12-01 20:00 ⏳ 2026-12-02', '- [ ] e ⏰ 2026-12-02 07:00'].join('\n');
	const items = datedItems(text, 0, list);
	test('timed first, by time, then the rest in list order', () => {
		const [tomorrow] = groupSchedule(items, '2026-12-01', '09:00');
		expect(tomorrow?.items.map((item) => item.title)).toEqual(['c', 'a', 'b', 'd']);
	});
	test('the default time places a date', () => {
		const [tomorrow] = groupSchedule(items, '2026-12-01', '19:00');
		expect(tomorrow?.items.map((item) => item.title)).toEqual(['a', 'c', 'b', 'd']);
	});
	test('a list group keeps that order', () => {
		const [tomorrow] = groupSchedule(items, '2026-12-01', '09:00');
		expect(byList(tomorrow?.items ?? [])[0]?.items.map((item) => item.title)).toEqual(['c', 'a', 'b', 'd']);
	});
	test('an item with no When stays out', () => expect(items.map((item) => item.title)).not.toContain('e'));
	test('Find matches the reminder as written', () => expect(matchesSchedule(items[1] as ScheduledItem, containing('2026-12-02 18'))).toBe(true));
});
```

  `byList` needs no change: a list's group keeps the order `items` has.

- [ ] **Step 2: Run them to see them fail**

  Run: `npx vitest run tests/core/schedule.test.ts`
  Expected: FAIL: the three order tests get `b`, `a`, `c`, `d`, and Find doesn't match the
  reminder. "An item with no When stays out" passes already; it pins the design's call.

- [ ] **Step 3: Implement.** `inScheduleOrder` sorts by day, then items whose reminder is on
  their day before the rest, those by `timeOf`, then by list name and place, as now. The existing
  callers' tests pass `DEFAULT_REMINDER_TIME`. `buildScheduleRow` calls `addReminder` after
  `addWhen`, with `overdue.defaultReminderTime`; the Schedule view passes the style's
  `defaultReminderTime` to `shownSchedule` and `scheduleStripTags`.

- [ ] **Step 4: Run the tests to see them pass, then the whole suite**

  Run: `npx vitest run tests/core/schedule.test.ts`, then `npm test`
  Expected: PASS.

- [ ] **Step 5: Commit and open the pull request.** Lint, build, tests and the docs check pass.
  Commit "Order the Schedule's days by reminder time".

### Task 3: The `⏰` stays on the item's date

**Files:**
- Modify: `src/core/reminder.ts` (`moveWhen`), `src/core/repeat-line.ts` (`removeWhen`,
  `comeBack`), `src/view/card-when.ts`, `src/view/item-quick-menu.ts`, `src/view/selection-menu.ts`
- Modify: `docs/superpowers/specs/2026-11-13-repeating-items-design.md` ("Coming back" puts `⏰`
  on the When it comes back with), `docs/superpowers/specs/2026-11-07-select-several-design.md`
  (the date actions move `⏰`, and Remove date removes it),
  `docs/superpowers/specs/2026-10-27-prince-lists-step-2-design.md` (setting the When moves `⏰`;
  removing it removes `⏰`), `docs/superpowers/specs/2026-12-01-calendar-reminders-design.md`
  ("Format": PrinceLists always writes a time, except that a move keeps a hand-written date-only
  `⏰` date-only)
- Test: `tests/core/reminder.test.ts`, `tests/core/repeat-line.test.ts`

**Interfaces:**
- Consumes: `reminderOf`, `setReminder` (Task 1); `setWhen` from `src/core/when.ts`.
- Produces: `moveWhen(line: string, day: string): string`: `setWhen(line, day)`, with a valid
  `⏰` put on `day`, keeping its time or its having none; a `⏰` that `reminderOf` doesn't read
  stays as written. `removeWhen` also removes the `⏰` field when it removes a When; a line with a
  `⏰` and no When keeps it.

- [ ] **Step 1: Write the failing tests**

```ts
describe('moveWhen', () => {
	test.each<[string, string, string]>([
		['- [ ] a ⏰ 2026-12-04 18:00 ⏳ 2026-12-04', '2026-12-10', '- [ ] a ⏰ 2026-12-10 18:00 ⏳ 2026-12-10'],
		['- [ ] a ⏰ 2026-12-31 09:00 ⏳ 2026-12-31', '2027-01-02', '- [ ] a ⏰ 2027-01-02 09:00 ⏳ 2027-01-02'],
		['- [ ] a ⏰ 2026-12-03 18:00 ⏳ 2026-12-04', '2026-12-10', '- [ ] a ⏰ 2026-12-10 18:00 ⏳ 2026-12-10'],
		['- [ ] a ⏰ 2026-12-04 ⏳ 2026-12-04', '2026-12-05', '- [ ] a ⏰ 2026-12-05 ⏳ 2026-12-05'],
		['- [ ] a ⏰ 2026-12-03 18:00', '2026-12-10', '- [ ] a ⏰ 2026-12-10 18:00 ⏳ 2026-12-10'],
		['- [ ] a ⏰ 2026-02-30 18:00 ⏳ 2026-12-04', '2026-12-10', '- [ ] a ⏰ 2026-02-30 18:00 ⏳ 2026-12-10'],
		['- [ ] a ⏳ 2026-12-04', '2026-12-10', '- [ ] a ⏳ 2026-12-10'],
	])('%s to %s', (line, day, moved) => expect(moveWhen(line, day)).toBe(moved));
});

// tests/core/repeat-line.test.ts
test('removing the When removes the time', () =>
	expect(removeWhen('- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04').line).toBe('- [ ] a'));
test('a time with no When stays', () =>
	expect(removeWhen('- [ ] a ⏰ 2026-12-04 09:00').line).toBe('- [ ] a ⏰ 2026-12-04 09:00'));
describe('comeBack puts the time on the When it comes back with', () => {
	const now = new Date(2026, 11, 2, 10, 0);
	test('from its date', () =>
		expect(comeBack('- [x] Water ✔ 2026-12-01 08:10 ⏰ 2026-12-01 21:00 🔁 every day ⏳ 2026-12-01', now)).toBe('- [ ] Water ⏰ 2026-12-02 21:00 🔁 every day ⏳ 2026-12-02'));
	test('from another day', () =>
		expect(comeBack('- [x] Bins ✔ 2026-12-01 08:10 ⏰ 2026-11-30 18:00 🔁 every day ⏳ 2026-12-01', now)).toBe('- [ ] Bins ⏰ 2026-12-02 18:00 🔁 every day ⏳ 2026-12-02'));
	test('with no date', () =>
		expect(comeBack('- [x] Stretch ✔ 2026-12-01 08:10 ⏰ 2026-11-20 07:30 🔁 every day', now)).toBe('- [ ] Stretch ⏰ 2026-12-02 07:30 🔁 every day ⏳ 2026-12-02'));
	test('on the When, not the due date', () =>
		expect(comeBack('- [x] Pay ✔ 2026-12-01 08:10 ⏰ 2026-11-29 18:00 🔁 every day 📅 2026-12-01 ⏳ 2026-11-29', now)).toBe('- [ ] Pay ⏰ 2026-11-30 18:00 🔁 every day 📅 2026-12-02 ⏳ 2026-11-30'));
	test('with a due date and no When, by as many days', () =>
		expect(comeBack('- [x] Pay ✔ 2026-12-01 08:10 ⏰ 2026-12-01 18:00 🔁 every day 📅 2026-12-01', now)).toBe('- [ ] Pay ⏰ 2026-12-02 18:00 🔁 every day 📅 2026-12-02'));
});
```

- [ ] **Step 2: Run them to see them fail**

  Run: `npx vitest run tests/core/reminder.test.ts tests/core/repeat-line.test.ts`
  Expected: FAIL: `moveWhen` not exported, `removeWhen` keeps `⏰`, and `comeBack` leaves `⏰`
  where it was.

- [ ] **Step 3: Implement.** `removeWhen` ends with `setReminder(…, null)` when the line had a
  When, so the card, the item's menu and a selection's Remove date all remove the time with the
  date; its doc comment says so. `comeBack` puts a valid `⏰` on the line's When once its dates
  have moved (`whenOf`), keeping its time. A line with a `📅` or `🛫` and no `⏳` has no When, so
  its `⏰`'s day moves by the anchor's change, as `moveDates` moves the rest. A line with no date
  comes back with a `⏳` on its next day (`moveWhen`), and the `⏰` goes on that day. `due` is the day the anchor moves to, the `📅`'s
  when the line has one, so it isn't the When. The card's When, the item's menu ("Set date to
  today", "Set date to tomorrow", "Set date…") and the selection's date actions call `moveWhen`
  where they call `setWhen` now. `setRepeat`, which gives an undated line today's When, leaves its
  `⏰` where it is: a `⏰` with no When was written for its own day.

- [ ] **Step 4: Run the tests to see them pass, then the whole suite**

  Run: `npx vitest run tests/core/reminder.test.ts tests/core/repeat-line.test.ts`, then `npm test`
  Expected: PASS. `grep -rn "setWhen(" src/view` prints nothing.

- [ ] **Step 5: Commit and open the pull request.** Lint, build, tests and the docs check pass.
  Commit "Keep an item's time on its date".

### Task 4: The default hour, and "Remove time"

**Files:**
- Modify: `src/core/reminder.ts`, `src/core/group-edits.ts` (`GroupState.anyTimed`),
  `src/core/group-menu.ts` (`removeTime`), `src/obsidian/settings.ts`, `src/main.ts`,
  `src/view/item-quick-menu.ts`, `src/view/selection-menu.ts`
- Modify: `docs/superpowers/specs/2026-10-20-prince-lists-design.md` ("Item actions": "Remove
  time" after "Remove date"), `docs/superpowers/specs/2026-11-07-select-several-design.md` (the
  selection's menu gains "Remove time"), `docs/superpowers/specs/2026-10-27-prince-lists-step-2-design.md`
  (Settings gains "Reminders"), `docs/superpowers/specs/2026-11-13-repeating-items-design.md`
  ("Setting a repeat": "Remove time" comes between Remove date and "Repeat…")
- Test: `tests/core/reminder.test.ts`, `tests/core/group-menu.test.ts`, `tests/core/group-edits.test.ts`

**Interfaces:**
- Consumes: `reminderOf`, `setReminder`, `formatTime`, `DEFAULT_REMINDER_TIME` (Task 1).
- Produces, in `src/core/reminder.ts`:
  - `REMINDER_TIMES`: `'00:00'` to `'23:00'`, a value per hour.
  - `reminderTimeOf(stored: unknown): string`: one of `REMINDER_TIMES`, else `DEFAULT_REMINDER_TIME`.
- Produces: `PrinceListsSettings.defaultReminderTime: string`; `GroupEntry` and `GroupChange` gain
  `'removeTime'`; `GroupState.anyTimed: boolean`, true when a selected item's line has a `⏰`
  `reminderOf` reads.

- [ ] **Step 1: Write the failing tests**

```ts
describe('reminderTimeOf', () => {
	test.each(['00:00', '09:00', '23:00'])('keeps %s', (time) => expect(reminderTimeOf(time)).toBe(time));
	test.each([undefined, 9, '9:00', '09:30', '24:00'])('the default for %j', (stored) => expect(reminderTimeOf(stored)).toBe('09:00'));
});
```

  In `tests/core/group-menu.test.ts`: `NONE` gains `anyTimed: false`; with
  `{ ...MIXED, anyTimed: true }`, the `date` group is `['today', 'tomorrow', 'pickDate',
  'removeDate', 'removeTime']`, and with `MIXED` as now;
  `changeMessage('removeTime', { changed: 4, skipped: 0 })` is `'Time removed from 4 items.'`. In
  `tests/core/group-edits.test.ts`: the two whole `GroupState`s it compares gain `anyTimed`; a
  selection with `- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04` has `anyTimed` true, and one with
  `- [ ] a ⏳ 2026-12-04` false.

- [ ] **Step 2: Run them to see them fail**

  Run: `npx vitest run tests/core`
  Expected: FAIL, `reminderTimeOf` not exported and no `removeTime` entry.

- [ ] **Step 3: Implement the core.** Run the tests again. Expected: PASS.

- [ ] **Step 4: Implement the setting.** A "Reminders" group after "Schedule" holds "Default
  reminder time", desc "The time Add time starts at, and the time shown for a reminder with only a
  date.", which the calendar's plan extends to the alerts, a dropdown of `REMINDER_TIMES`, each
  shown with `formatTime` in `getLanguage()`. `loadSettings` reads it through `reminderTimeOf`; the look passes it as
  `defaultReminderTime`; `settingChanged` calls `overdueLook.changed()` for it, and so does
  `onExternalSettingsChange` when it differs from before, beside the other look fields.

- [ ] **Step 5: Implement "Remove time".** The item's menu shows "Remove time" (icon `bell-off`)
  after "Remove date" while `reminderOf` reads the item's line, and writes `setReminder(text, null)`
  through `queueLineEdit`. The selection's menu shows it after "Remove date" while `anyTimed`, and
  writes the same through `changeSelection(view, 'removeTime', …)`, as Remove date does.

- [ ] **Step 6: Run the whole suite, lint and build, and check by hand**

  Run: `npm test`, `npm run lint`, `npm run build`. Expected: all pass. In a demo vault copy on
  desktop: "Remove time" on an item and on a selection removes `⏰`; changing "Default reminder
  time" changes the time a date-only `⏰` shows, at once, in open lists and the Schedule.

- [ ] **Step 7: Commit and open the pull request.** The docs check passes. Commit "Set the
  default reminder time, and remove a time from the menus".

### Task 5: The date selector

Starts once the risk checks have recorded how the date selector's inputs behave on both phones
(Architecture); if they found a platform where a date or time input in a modal can't be set, raise
it in the issue before building.

**Files:**
- Create: `src/view/date-selector.ts`
- Modify: `src/view/card-when.ts` (the When opens the selector), `src/view/card.ts`,
  `src/view/list-view.ts` (`datePopover`, as `repeatPopover`), `src/view/events.ts`,
  `src/view/field-events.ts`, `src/view/popover-press.ts`, `src/view/item-quick-menu.ts`
  ("Set date…" opens the selector), `styles.css`
- Modify: `docs/superpowers/specs/2026-10-27-prince-lists-step-2-design.md` (the When opens the
  date selector; the card's When shows the time; "The picker's own Clear or Reset removes the
  When", which the selector's "Remove date" joins, away from the card's buttons),
  `docs/superpowers/specs/2026-10-20-prince-lists-design.md` ("Set date…" opens the date selector;
  "An item's When" in "Editing"; a click in the list while a popover is open, which the date
  selector joins)
- Test: `tests/core/reminder.test.ts`

**Interfaces:**
- Consumes: `reminderOf`, `setReminder`, `reminderLabel` (Task 1); `moveWhen`, `removeWhen`
  (Task 3); `defaultReminderTime` on the look (Task 4); `placeCardPopover` from
  `src/view/card-tools.ts`, and `openRepeatPopover`'s desktop-popover, phone-modal pattern.
- Produces, in `src/core/reminder.ts`: `timeFromInput(value: string): string | null`, the time
  input's value as `HH:mm`, or null for an empty or unreadable one; `setTime(line: string, time:
  string): string`, a valid `⏰` keeping its day with `time`, or else a `⏰` on the When's day in
  the first `⏰`'s place, so an unreadable one is written over (Review Focus 2), or the line as it
  is with neither. `moveWhen` leaves an unreadable `⏰` alone instead, since moving a date edits no
  time. In `src/view/date-selector.ts`:
  `openDateSelector(view: PrinceListView): void` and `closeDateSelector(view: PrinceListView): void`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('timeFromInput', () => {
	test.each(['00:00', '18:05', '23:59'])('reads %s', (value) => expect(timeFromInput(value)).toBe(value));
	test.each(['', '9:00', '24:00', '18:05:30', '18:60'])('reads none from %j', (value) => expect(timeFromInput(value)).toBeNull());
});
describe('setTime', () => {
	test.each<[string, string, string]>([
		['- [ ] a ⏳ 2026-12-04', '09:00', '- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-12-04 09:00 ⏳ 2026-12-04', '18:30', '- [ ] a ⏰ 2026-12-04 18:30 ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-12-04 ⏳ 2026-12-04', '18:00', '- [ ] a ⏰ 2026-12-04 18:00 ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-02-30 09:00 ⏳ 2026-12-04', '18:30', '- [ ] a ⏰ 2026-12-04 18:30 ⏳ 2026-12-04'],
		['- [ ] a ⏰ 2026-12-03 18:00', '07:30', '- [ ] a ⏰ 2026-12-03 07:30'],
		['- [ ] a', '09:00', '- [ ] a'],
	])('%s at %s', (line, time, set) => expect(setTime(line, time)).toBe(set));
});
```

- [ ] **Step 2: Run them to see them fail**

  Run: `npx vitest run tests/core/reminder.test.ts`
  Expected: FAIL, `timeFromInput` and `setTime` not exported.

- [ ] **Step 3: Implement `timeFromInput` and `setTime`.** Run the tests again. Expected: PASS.

- [ ] **Step 4: Implement the selector.** A click on the card's When opens it, as the repeat
  button opens its popover: placed with `placeCardPopover` on desktop, in a `Modal` on a phone,
  titled "Date". It holds, top to bottom:
  - the date, an `<input type="date">` with `aria-label` "Date", whose change writes `moveWhen`,
    or `removeWhen` when emptied, as the When's input writes now;
  - with a date and no `⏰`, a button "Add time" with the `bell` icon, which writes
    `setTime(text, defaultReminderTime)`;
  - with a `⏰`, the `bell` icon, an `<input type="time">` with `aria-label` "Time", whose change
    writes `setTime` with the time `timeFromInput` reads, and nothing for a value it can't read,
    and a button with the `x` icon and `aria-label` "Remove time", which writes
    `setReminder(text, null)`;
  - with a date, "Remove date", which runs `queueRemoveWhen`.

  Each write goes through the card's line edit, and the selector redraws from the new line, as
  the repeat popover does. Escape, a click outside and closing the card close it; while the
  platform's picker shows over it, a press closes only the picker, as `pickerShowed` decides for
  the When's input now (`popover-press.ts`). The card's When
  shows the day, and with a `⏰` the bell and `reminderLabel`. "Set date…" in the item's menu
  opens the card with the selector open.

- [ ] **Step 5: Run the whole suite, lint and build**

  Run: `npm test`, `npm run lint`, `npm run build`
  Expected: all pass.

- [ ] **Step 6: Check by hand** on desktop, the Android emulator and an iPhone, in a demo vault
  copy:
  - A tap on the When opens the selector; a tap on its date opens the platform's picker, and
    choosing a day writes it and moves a `⏰` with it.
  - "Add time" writes `⏰` at the default hour, and the time input changes it; × removes it.
  - "Remove date" removes the date and the time; "Set date…" in the item's menu opens the selector.
  - The selector stays open while the platform's picker shows.

- [ ] **Step 7: Commit and open the pull request.** The docs check passes. Commit "Set an item's
  date and time in a date selector".
