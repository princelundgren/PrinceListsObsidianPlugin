# Date selector month grid Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the date selector's and the selection's "Set date" date inputs with a month grid
of PrinceLists' own, and its time with a text field on desktop and the platform's time input on a
phone or tablet, on every device.

**Architecture:** The grid's arithmetic (weeks, key moves, week start) is pure TypeScript in
`src/core/month-grid.ts`, and reading a typed time in `src/core/typed-time.ts`. One view module, `src/view/month-grid.ts`, draws the grid
and handles its clicks and keys through functions its owner calls: the view's delegated listeners
for the popover, and a modal's own listeners for a modal. The date selector and the selection's
"Set date" modal each embed it.

**Tech Stack:** TypeScript, Obsidian's API (`Modal`, `Platform`, `setIcon`, `getLanguage`), `Intl`,
vitest with jsdom.

**Spec:** [calendar reminders](../specs/2026-12-01-calendar-reminders-design.md), "Setting it",
risk 1 and "Docs the build changes".

## Global Constraints

- Documented Obsidian APIs only; no Node.js or Electron APIs in `src/`; no new dependency.
- Styling with Obsidian's CSS variables and Lucide icons only; no `:has()` (`tests/styles.test.ts`
  checks).
- Interface text in sentence case: "Today", "Tomorrow", "Add time", "Clear", "Previous month",
  "Next month", "Date", "Time", "Remove time", "Set date", "Mixed".
- The view's own elements use one delegated listener per container; a modal's content takes its
  own listeners, as `DateSelectorModal` does now.
- Writes only through `moveWhen`, `setTime`, `setReminder`, `queueLineEdit` and `queueRemoveWhen`,
  each on a user action; never rewrite the line.
- Desktop and tablet (`!Platform.isPhone`): a popover under the When. Phone (`Platform.isPhone`):
  Obsidian's `Modal`. The repeat popover is not changed.
- On a phone or tablet each day and button is at least 44 by 44 px, below that only where seven
  days and the modal's padding don't fit.
- Words from `Intl.DateTimeFormat(getLanguage())`; the week's first day from `navigator.language`'s
  region, Monday where it names none or no week info exists.
- Dates from `0001-01-01` to `9999-12-31` only.
- Files under about 300 lines; tabs and single quotes.

## Review Focus

- A time typed loosely, such as `1830` or `6:30pm`, or text that names no time: the field writes
  the time it reads, and else writes nothing and shows the line's time again (Task 3's
  `typedTime` tests and "typing a time").
- Moving by a month from the 31st, and by a year from 29 February: the last day of the shorter
  month (Task 1 `moveDay` tests).
- The line changing under the selector (a write from another device, an undo, Add time): the grid
  redraws from the line, and the shown month moves only when the chosen day changed and left it
  (Task 3 tests "follows the line" and "keeps the month paged to").
- A selection whose items have different dates or none: "Set date" opens on today's month with no
  day chosen (Task 4 `commonWhen` tests).
- Focus across a redraw: after a day is chosen, a key moves to another month, or › is pressed, focus
  stays on the day or the button, and the popover stays open (Task 2 test "keeps focus across a
  redraw").

---

### Task 1: The grid's arithmetic

**Files:**
- Create: `src/core/month-grid.ts`
- Test: `tests/core/month-grid.test.ts`

**Interfaces:**
- Produces:
  - `type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7` (ISO: 1 is Monday, 7 is Sunday)
  - `interface Month { year: number; monthIndex: number }` (`monthIndex` 0 to 11)
  - `type GridKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'PageUp' | 'PageDown' | 'Shift+PageUp' | 'Shift+PageDown'`
  - `firstWeekday(tag: string): Weekday`
  - `monthOf(day: string): Month`
  - `stepMonth(month: Month, by: number): Month | null` (null past January 0001 or December 9999)
  - `monthWeeks(month: Month, firstDay: Weekday): (string | null)[][]` (rows of 7; null outside the month)
  - `moveDay(day: string, key: GridKey, firstDay: Weekday): string` (a move past `0001-01-01` or
    `9999-12-31` stays on `day`)
  - `timeChoices(time: string | null): string[]`

- [ ] **Step 1: Write the failing tests**

```ts
test('firstWeekday reads the region', () => {
	expect(firstWeekday('sv-SE')).toBe(1);
	expect(firstWeekday('en-US')).toBe(7);
	expect(firstWeekday('ar-EG')).toBe(6);
});
test('firstWeekday is Monday without a region or a valid tag', () => {
	expect(firstWeekday('en')).toBe(1);
	expect(firstWeekday('')).toBe(1);
});
// `firstWeekday` reads only `Intl.Locale`, so the stand-ins hold nothing else.
test('firstWeekday reads the older weekInfo, and is Monday with neither', () => {
	vi.stubGlobal('Intl', { Locale: class { region = 'US'; weekInfo = { firstDay: 7 }; } });
	expect(firstWeekday('en-US')).toBe(7);
	vi.stubGlobal('Intl', { Locale: class { region = 'US'; } });
	expect(firstWeekday('en-US')).toBe(1);
});
test('monthWeeks starts each row on the first weekday', () => {
	const december = monthWeeks({ year: 2026, monthIndex: 11 }, 1);
	expect(december).toHaveLength(5);
	expect(december[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
	expect(december[4]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
	expect(monthWeeks({ year: 2027, monthIndex: 1 }, 1)).toHaveLength(4);
	expect(monthWeeks({ year: 2027, monthIndex: 1 }, 7)).toHaveLength(5);
	expect(monthWeeks({ year: 1, monthIndex: 0 }, 1)[0]?.[0]).toBe('0001-01-01');
});
test('moveDay moves by a day, a week and to the week\'s ends', () => {
	expect(moveDay('2026-12-01', 'ArrowRight', 1)).toBe('2026-12-02');
	expect(moveDay('2026-12-01', 'ArrowLeft', 1)).toBe('2026-11-30');
	expect(moveDay('2026-12-01', 'ArrowDown', 1)).toBe('2026-12-08');
	expect(moveDay('2026-12-01', 'ArrowUp', 1)).toBe('2026-11-24');
	expect(moveDay('2026-12-03', 'Home', 1)).toBe('2026-11-30');
	expect(moveDay('2026-12-03', 'End', 1)).toBe('2026-12-06');
	expect(moveDay('2026-12-03', 'Home', 7)).toBe('2026-11-29');
	expect(moveDay('2026-12-03', 'End', 7)).toBe('2026-12-05');
});
test('moveDay by a month or a year lands on the last day of a shorter month', () => {
	expect(moveDay('2027-01-31', 'PageDown', 1)).toBe('2027-02-28');
	expect(moveDay('2026-03-31', 'PageUp', 1)).toBe('2026-02-28');
	expect(moveDay('2028-02-29', 'Shift+PageUp', 1)).toBe('2027-02-28');
	expect(moveDay('2026-12-01', 'Shift+PageDown', 1)).toBe('2027-12-01');
});
test('moveDay stays inside 0001 to 9999', () => {
	expect(moveDay('0001-01-01', 'ArrowLeft', 1)).toBe('0001-01-01');
	expect(moveDay('9999-12-31', 'ArrowRight', 1)).toBe('9999-12-31');
	expect(moveDay('9999-12-15', 'PageDown', 1)).toBe('9999-12-15');
	expect(moveDay('9999-12-28', 'ArrowDown', 1)).toBe('9999-12-28');
});
test('stepMonth stops at the format\'s years', () => {
	expect(stepMonth({ year: 2026, monthIndex: 11 }, 1)).toEqual({ year: 2027, monthIndex: 0 });
	expect(stepMonth({ year: 1, monthIndex: 0 }, -1)).toBeNull();
	expect(stepMonth({ year: 9999, monthIndex: 11 }, 1)).toBeNull();
});
test('timeChoices lists every 15 minutes, with an off-step time in its place', () => {
	const steps = timeChoices(null);
	expect(steps).toHaveLength(96);
	expect([steps[0], steps[95]]).toEqual(['00:00', '23:45']);
	expect(timeChoices('18:15')).toEqual(steps);
	const off = timeChoices('18:05');
	expect(off).toHaveLength(97);
	expect(off.slice(72, 75)).toEqual(['18:00', '18:05', '18:15']);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run tests/core/month-grid.test.ts`
Expected: FAIL, the module doesn't exist.

- [ ] **Step 3: Implement them in `src/core/month-grid.ts`**

The test file has `afterEach(() => vi.unstubAllGlobals())`. Days go through `utcOf` and `utcTime` from `src/core/when.ts`, so years 1 to 99 stay
themselves. `firstWeekday` catches only the `RangeError` an invalid tag throws, reads `region`,
then `getWeekInfo?.()` or `weekInfo`, through a local type, since `tsconfig.json`'s `lib` is
ES2021 and has neither.

- [ ] **Step 4: Run them and see them pass**

Run: `npx vitest run tests/core/month-grid.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/month-grid.ts tests/core/month-grid.test.ts
git commit -m "Work out a month's weeks, key moves, week start and time list"
```

### Task 2: The month grid's view

**Files:**
- Create: `src/view/month-grid.ts`, `tests/view/obsidian-dom.ts`
- Modify: `tests/view/date-selector.test.ts` (its DOM stand-ins move to `obsidian-dom.ts`),
  `styles.css`
- Test: `tests/view/month-grid.test.ts`

**Interfaces:**
- Consumes: Task 1's `Month`, `Weekday`, `GridKey`, `monthOf`, `stepMonth`, `monthWeeks`, `moveDay`.
- Produces:

```ts
export interface MonthGridOptions {
	chosen: string | null;
	today: string;
	language: string;
	firstDay: Weekday;
	onChoose: (day: string) => void;
}
export interface MonthGrid { el: HTMLElement; options: MonthGridOptions; shown: Month; focusDay: string }
export function buildMonthGrid(parent: HTMLElement, options: MonthGridOptions): MonthGrid;
/** Redraws with `chosen`; moves to its month only when `chosen` differs from the last one and is outside the shown month. */
export function showChosen(grid: MonthGrid, chosen: string | null): void;
/** Handles a click on ‹, › or a day (focusing the day, then calling `onChoose`); returns whether `target` was on one. */
export function monthGridClick(grid: MonthGrid, target: HTMLElement): boolean;
/** Handles a key on a day, calling `preventDefault` on it; returns whether it was one of `GridKey`, Enter or Space. */
export function monthGridKeyDown(grid: MonthGrid, evt: KeyboardEvent): boolean;
export function focusMonthGrid(grid: MonthGrid): void;
```

- **Never remove what may hold focus:** the grid keeps one header and a table of six rows of seven
  cells for its life. Showing a month rewrites the cells' text and attributes in place, and hides
  the rows it doesn't use, so the grid shows only the weeks the month needs. Removing a focused
  element blurs it (`src/view/dom.ts`), and the date selector closes when focus leaves it. Before it
  hides a row, ‹ or › that holds focus, focus moves to `focusDay`'s cell.
- **The drawing:** a header with ‹ (`chevron-left`, `aria-label` "Previous month"), the month and
  year (`{ month: 'long', year: 'numeric' }`, `aria-live="polite"`) and › (`chevron-right`, "Next
  month"), each hidden where `stepMonth` gives null; then a `table` with `role="grid"`, whose `th`
  hold the short weekday with its long name in `abbr`, and whose `td` with a day have
  `role="gridcell"`, `data-day`, an `aria-label` from `{ dateStyle: 'full' }`, `tabindex` 0 on
  `focusDay` and -1 elsewhere, `aria-selected="true"` on the chosen day only, and
  `aria-current="date"` and `is-today` on today. All formats take `timeZone: 'UTC'` on `utcOf`.
- **`focusDay`** starts as the chosen day, else today, else the shown month's first day.
- **Keys:** a key on a day moves from that day by `moveDay` into `focusDay`, redraws the month it
  lands in, and focuses it; Enter or Space chooses that day as a click does. The day with focus
  can differ from `focusDay`: a mouse press that ends off a day focuses it without a click. In a
  page whose computed `direction` is `rtl`, ArrowLeft and ArrowRight swap before `moveDay`.
- **Styles:** seven columns of equal width (`table-layout: fixed`), and every cell `--input-height`
  high. Under `.princelists-is-mobile`, which `buildMonthGrid` sets on its element
  when `Platform.isMobile`, cells take `height: 44px`, since CSS leaves `min-height` on a table cell
  undefined, and no `min-width`, so a modal narrower than 308 px shares its width among them, and
  ‹ › are 44 by 44. ‹ and › mirror under `:dir(rtl)`.

- [ ] **Step 1: Move the DOM stand-ins** from `tests/view/date-selector.test.ts` into
  `tests/view/obsidian-dom.ts`, imported for its side effects by both tests, run
  `npx vitest run tests/view` to see it still pass, and commit it alone: "Move the view tests'
  Obsidian DOM stand-ins into a file of their own".

- [ ] **Step 2: Write the failing tests** in `tests/view/month-grid.test.ts`, with language `'en'`
  and today `'2026-12-01'`:

```ts
test('draws the chosen month with today and the chosen day marked', () => {
	const grid = buildMonthGrid(document.body, { chosen: '2026-12-04', today: '2026-12-01', language: 'en', firstDay: 1, onChoose: () => undefined });
	expect(grid.el.querySelector('[aria-live]')?.textContent).toBe('December 2026');
	expect(grid.el.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
	expect(dayCell(grid, '2026-12-04').getAttribute('aria-selected')).toBe('true');
	expect(dayCell(grid, '2026-12-01').getAttribute('aria-current')).toBe('date');
	expect(dayCell(grid, '2026-12-04').getAttribute('aria-label')).toBe('Friday, December 4, 2026');
	expect(dayCell(grid, '2026-12-04').tabIndex).toBe(0);
	expect(grid.el.querySelector('th')?.getAttribute('abbr')).toBe('Monday');
});
test('a click on a day chooses it, and › shows the next month', () => { /* onChoose('2026-12-10'); then "January 2027" */ });
test('PageDown moves focus to the same day next month', () => { /* focusDay '2027-01-04', cell focused */ });
test('Shift+PageDown moves focus to the same day next year', () => { /* focusDay '2027-12-04' */ });
test('Enter and Space choose the focused day', () => { /* onChoose('2026-12-04') for each */ });
// A mouse press on a day that ends off it focuses the day without a click.
test('keys act on the day that has focus', () => { /* focusDay 12-04; ArrowRight on 12-10 gives 12-11; Enter on 12-14 chooses it */ });
test('starts the week on the first day it is given', () => { /* firstDay 7: first th abbr "Sunday", 12-01 in the first row's third cell */ });
test('swaps Left and Right in a right-to-left page', () => { /* dir="rtl" on body: ArrowLeft from 12-04 gives 12-05 */ });
test('showChosen keeps the month paged to unless the chosen day changes', () => { /* chosen 12-04, › to January, showChosen('2026-12-04') keeps January; showChosen('2026-12-05') shows December */ });
// jsdom fires no focusout on a removed element, so each step checks that the focused element is the
// same one, still attached: a grid that rebuilt itself and focused the new cell would fail.
test('keeps focus across a redraw', () => { /* onChoose calls showChosen(grid, day); focus 12-10's cell, click it: activeElement toBe that cell, isConnected; PageDown from 12-31: the cell focused before is still connected, and activeElement is 2027-01-31's; ›.focus(), click: activeElement toBe the same ›, isConnected; chosen '0001-02-15', ‹.focus(), click: ‹ hidden and activeElement is 0001-01-15's cell */ });
test('hides ‹ in January 0001', () => { /* chosen '0001-01-15': ‹ hidden, › not, the title exactly "January 1" */ });
test('hides › in December 9999', () => { /* chosen '9999-12-31': › hidden; ArrowRight there leaves focusDay '9999-12-31' */ });
test('shows only the weeks the month needs', () => { /* February 2027: 4 rows of days, then 2 hidden rows with no data-day; August 2026: 6 rows of days, none hidden */ });
```

  `dayCell(grid, day)` is the test's own `grid.el.querySelector(`[data-day="${day}"]`)`.

- [ ] **Step 3: Run them and see them fail**

Run: `npx vitest run tests/view/month-grid.test.ts`
Expected: FAIL, the module doesn't exist.

- [ ] **Step 4: Implement `src/view/month-grid.ts` and its styles**

- [ ] **Step 5: Run the tests, lint and build**

Run: `npx vitest run tests/view && npm run lint && npm run build`
Expected: PASS, no warnings.

- [ ] **Step 6: Commit** in two commits under AGENTS.md's 300 lines, each with its tests and each
  passing Step 5 alone: the drawing, `showChosen` and the styles as "Draw a month grid that screen
  readers can read"; then `monthGridClick`, `monthGridKeyDown`, their tests and the `win` and
  `targetNode` stand-ins as "Choose a day in the month grid with a click or a key".

### Task 3: The date selector uses the grid

**Files:**
- Modify: `src/view/date-selector.ts`, `src/view/events.ts`, `src/view/field-events.ts`,
  `src/view/popover-press.ts`, `src/view/card-when.ts`, `src/view/keys.ts`, `src/core/reminder.ts`,
  `styles.css`, `scripts/pictures/scenes/list-desktop.mjs`
- Create: `src/core/typed-time.ts`
- Docs: the step two design ("Setting a When" and its risk 5), the step one design (the When in
  "Editing", and clicks outside a popover), and the repeating items design ("A popover")
- Test: `tests/view/date-selector.test.ts`, `tests/core/reminder.test.ts`,
  `tests/core/typed-time.test.ts`

**Starts once risk 1's date selector results are in the design** (the risk-check plan's Task 3,
Step 3, then its Task 6). A result the design doesn't cover goes back to the maintainer first.
It builds on the selector the reminder field plan's Task 5 built, with its date and time inputs,
and `setTime` and `timeFromInput` in `src/core/reminder.ts`; this task replaces those inputs.

**Interfaces:**
- Consumes: Task 1's `firstWeekday`; Task 2's `buildMonthGrid`, `showChosen`, `monthGridClick`,
  `monthGridKeyDown`, `focusMonthGrid`. Task 1's `timeChoices` goes, with nothing left to use it.
- Produces: `DateControls` becomes
  `{ today: HTMLElement; tomorrow: HTMLElement; grid: MonthGrid; timeRow: HTMLElement; addTime: HTMLElement; time: HTMLInputElement; removeTime: HTMLElement; clear: HTMLButtonElement }`;
  `typedTime(typed: string, language: string): string | null` in `src/core/typed-time.ts`;
  `isDateSelectorTime(view, target)`, `writeDateSelectorTime(view)` and
  `pressOutsideDateSelector(view)`. `dateSelectorInput` goes; the other exports keep their names
  and signatures.

- **Opening:** the popover when `!Platform.isPhone`, the modal when `Platform.isPhone`. Focus goes
  to the grid (`focusMonthGrid`) only when `Platform.isDesktop`.
- **Order, which is also the Tab order:** "Today" (`calendar-check`) and "Tomorrow"
  (`calendar-plus`) in a row of their own; then the grid (‹, ›, the days); then the time row, a
  visible "Time" label and one box (`princelists-time-box`) holding either a full-width "Add time"
  button or the time field, named by the label through `aria-labelledby`, and the × named "Remove
  time" over the field's end, as Obsidian's search field holds its clear button, so the field's
  own focus ring goes round the whole box; then "Clear", an ordinary Obsidian `button`, always
  shown and `disabled` while the line has no When. The time field is a text field on desktop and
  `<input type="time">` when `Platform.isMobile`. The time controls show only
  while the line has a When: a `⏰` on an item without one shows none, and stays as written, while
  the time row keeps its place, empty.
- **Writes:** a day, Today (`dayOf(new Date())`) or Tomorrow (`dayAfter(new Date())`) write
  `moveWhen` and keep the selector open. The text field writes `setTime` with what `typedTime`
  reads on its `change` and on Enter (`onKeyDown`), and the time input with its value on its
  `change`, heard in `dateSelectorChange` (the modal's own listener in a modal); text that names no
  time, and an empty time input, write nothing and show the line's time again. A press in the list
  outside the selector writes the text field's time, if it has focus, before closing it
  (`pressOutsideDateSelector`); Escape doesn't. Add time, × and Clear as Remove date was. Add
  time's focus goes to the field, and ×'s to Add time. Clear's goes to the grid
  (`focusMonthGrid`) in `refreshDateSelector`, before it sets `disabled`: Chromium blurs a focused
  button that turns disabled, and that focusout would close the popover.
- **Redrawing:** `refreshDateSelector` calls `showChosen` with the line's When, and shows the
  line's time in the field only while it doesn't have focus: `HH:mm` in the time input, and
  `formatTime(time, getLanguage())` in the text field.
- **Touch targets:** the selector's element also takes `princelists-is-mobile` when
  `Platform.isMobile`, since the modal sits outside the view's content. Under it Today, Tomorrow,
  Add time, × and Clear are at least 44 by 44 and the time input at least 44 tall, so the time
  box, which Add time or the field sets, is 44 tall inside its border; on desktop the box is
  `--input-height`. The popover's `width: 16em`
  (`styles.css`, `.princelists-date-popover`) gives way to one that fits seven 44 px days.
- **Keys:** `onKeyDown` passes a key on a day in the selector to `monthGridKeyDown`, before its
  Escape handling; the modal's own keydown listener does the same. In `keys.ts`, Shift+ArrowUp and
  Shift+ArrowDown also return true when `isInDateSelector(view, targetOf(evt))`, leaving the key.
- **No picker to follow:** the date input's `followPicker`, `pickerShowed` and `whenKeyDown` go
  from `card-when.ts`, with `closePopoverAt`'s case for a showing picker. `buildMonthGrid` gets
  `firstWeekday(navigator.language)`.
- **The scene:** `list-desktop` no longer clicks the date input: focus is on today as the
  selector opens, so its two ArrowRight presses and Enter stay. Enter now chooses the day and
  leaves the selector open, showing it, and the Escape after the 800 ms wait closes it; its comment
  says so. The README picture it takes, `docs/images/list-desktop.gif`, is retaken at the next
  release, as AGENTS.md's Releases step 1 does for each picture whose view of the plugin changed.

- [ ] **Step 1: Rewrite the failing tests** in `tests/view/date-selector.test.ts`: the date input's
  tests become the grid's, and these are added:

```ts
test('a day sets the date and the selector stays open', () => { /* focus [data-day="2026-12-10"], click it: line has ⏳ 2026-12-10, view.datePopover not null, activeElement toBe that same cell, isConnected */ });
test('Today and Tomorrow set the date', () => { /* fake timers at 2026-12-01T12:00 local: ⏳ 2026-12-01, then ⏳ 2026-12-02 */ });
test("shows the time in a text field, in the language's clock", () => { /* line ⏰ 2026-12-04 18:05: field type 'text', value formatTime('18:05', 'en') */ });
test('writes on Enter, and the selector stays open', () => { /* type '1830', Enter: ⏰ 2026-12-04 18:30 */ });
test('a press outside writes the time typed in the field, then closes', () => { /* focused field '1830', pressOutsideDateSelector: 18:30, view.datePopover null */ });
test('keeps the month paged to', () => { /* › to January, Add time, refresh: grid still shows January 2027 */ });
test('Clear empties the date and time, and the grid takes focus on today before Clear is disabled', () => { /* replaces the date input's test: activeElement is today's cell */ });
test('follows the line', () => { /* line changes to ⏳ 2027-03-02, refresh: grid shows March 2027 */ });
test('opens as a popover on a tablet and a modal on a phone', () => { /* Platform { isPhone: false, isTablet: true } → .princelists-date-popover; { isPhone: true } → Modal opened */ });
test('focuses the grid on desktop only', () => { /* isDesktop false: activeElement is body */ });
test('shows no time controls for a ⏰ without a When', () => { /* line - [ ] a ⏰ 2026-12-04 18:00: addTime and timeRow hidden */ });
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run tests/view/date-selector.test.ts`
Expected: FAIL on the new tests.

- [ ] **Step 3: Implement the selector, its wiring and styles**, and remove the `<input
  type="date">` with its CSS, `timeFromInput` with its tests, and `WHEN_INPUT_CLASS`'s uses in
  `events.ts` and `field-events.ts`. `typedTime` comes with tests of its own, written first. `whenClick`
  stays while `DateModal` uses it (Task 4).

- [ ] **Step 4: Run every check**

Run: `npm test && npm run lint && npm run build && node scripts/check-docs.mjs && node --test "scripts/pictures/*.test.mjs"`
Expected: all pass.

- [ ] **Step 5: Update the docs** the spec's "Docs the build changes" names for this task (Files,
  above), and run `node scripts/check-docs.mjs`.

- [ ] **Step 6: Commit**

```bash
git add -A src tests styles.css scripts/pictures/scenes/list-desktop.mjs docs
git commit -m "Set an item's date and time with the month grid and a time field"
```

- [ ] **Step 7: Check by hand** on macOS, an iPhone, an iPad and the Android emulator, in a test
  vault. On each: where it opens; days and buttons at least 44 px on the phone and tablet; no
  on-screen keyboard; the popover or modal open while the time input's picker shows; the week's
  first day. On macOS also the keys, Shift+Down on a day, Escape, and a click outside while a typed
  time waits in the field. The pull request names the targets checked and those left.

### Task 4: The selection's "Set date" uses the grid

**Files:**
- Modify: `src/view/date-modal.ts`, `src/view/selection-menu.ts`, `src/core/group-edits.ts`,
  `src/view/card-when.ts`, `styles.css`
- Docs: the select-several design ("Set date…")
- Test: `tests/core/group-edits.test.ts`, `tests/view/date-modal.test.ts`

**Interfaces:**
- Consumes: Task 1's `firstWeekday`; Task 2's `buildMonthGrid`, `monthGridClick`,
  `monthGridKeyDown`, `focusMonthGrid`.
- Produces: `commonWhen(text: string, contentStart: number, rows: readonly number[]): string | null`
  in `src/core/group-edits.ts`, beside `groupState`, whose arguments it takes: the When every
  selected item has, headings left out; null when there are no items, or one has none or another
  date. `new DateModal(app, chosen: string | null, onSet: (day: string) => void)`.

- **The modal:** titled "Set date", it holds Today, Tomorrow and the grid, opened on `chosen`'s
  month with it chosen, else today's month with none. A day, Today or Tomorrow closes it, then
  calls `onSet`; Task 5 changes this, keeping it open for a time, so the two land in that order.
  No Cancel or Set. Focus goes to the grid only when `Platform.isDesktop`. Today
  and Tomorrow carry the same icons as in the date selector, and the grid gets
  `firstWeekday(navigator.language)`.
- **Removed:** `whenClick`, `WHEN_INPUT_CLASS` and any CSS left for the date input; the picker
  tracking in `card-when.ts` then takes only `HTMLSelectElement`.

- [ ] **Step 1: Write the failing tests**

```ts
test('commonWhen is the selected items\' shared When, headings left out', () => {
	const text = '# Week\n- [ ] a ⏳ 2026-12-04\n- [ ] b ⏳ 2026-12-04\n- [ ] c ⏳ 2026-12-05\n- [ ] d\n';
	expect(commonWhen(text, 0, [0, 1, 2])).toBe('2026-12-04');
	expect(commonWhen(text, 0, [1, 3])).toBeNull();
	expect(commonWhen(text, 0, [1, 4])).toBeNull();
	expect(commonWhen(text, 0, [0])).toBeNull();
});
```

  and in `tests/view/date-modal.test.ts`: "a day sets it and closes", "Today sets today", "opens on
  the shared date, chosen", "opens on today's month with no day chosen", "has no Cancel or Set".

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run tests/core/group-edits.test.ts tests/view/date-modal.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the modal and `commonWhen`,** and pass
  `commonWhen(view.text, contentStartLine(view.text), view.selection.lines())` from
  `selection-menu.ts`'s `pickDate`; then remove what's listed above.

- [ ] **Step 4: Run every check**

Run: `npm test && npm run lint && npm run build && node scripts/check-docs.mjs`
Expected: all pass, and `grep -rniE "when_input|when-input|whenClick|type: 'date'" src styles.css` prints nothing.

- [ ] **Step 5: Update the select-several design's "Set date…"** to the spec's bullet, and run
  `node scripts/check-docs.mjs`.

- [ ] **Step 6: Commit**

```bash
git add src tests styles.css docs
git commit -m "Set a selection's date with the month grid, closing on the day chosen"
```

- [ ] **Step 7: Check by hand** on macOS, an iPhone, an iPad and the Android emulator: a selection with one shared
  date, mixed dates and none; a tap sets every item and closes; Undo takes it back.

### Task 5: The selection's "Set date" sets a time

The spec's "A selection's "Set date…"" bullet (owner, 2026-12-02): the modal gets the date
selector's time row and stays open after a day.

**Files:**
- Create: `src/view/time-row.ts` (the time row, moved out of `date-selector.ts`),
  `src/view/selection-date.ts` (what the modal reads from and writes to the selection)
- Modify: `src/view/date-selector.ts`, `src/view/date-modal.ts`, `src/view/selection-menu.ts`,
  `src/view/selection-bar.ts`, `src/view/list-view.ts`, `src/core/group-edits.ts`,
  `src/core/group-menu.ts`, `styles.css` ("Mixed" beside a time input)
- Test: `tests/core/group-edits.test.ts`, `tests/core/group-menu.test.ts`,
  `tests/view/date-modal.test.ts`, `tests/view/selection-bar.test.ts`

**Interfaces:**
- Consumes: Task 4's `commonWhen` and `DateModal`; `setTime`, `moveWhen`, `setReminder`,
  `reminderOf`, `timeOf`, `typedTime`.
- Produces:
  - `buildTimeRow(parent: HTMLElement): TimeRow` and `showTime(field, time)` in
    `src/view/time-row.ts`, where `TimeRow` is `{ row, addTime, time, removeTime, mixed }`;
    `buildSelector` uses them, with no change to what it draws (its own commit).
  - `commonTime(text, contentStart, rows, defaultTime): { kind: 'none' } | { kind: 'same'; time: string } | { kind: 'mixed' }`
    in `src/core/group-edits.ts`, read from the selected items that have a When.
  - `GroupChange` in `src/core/group-menu.ts` gains `'setTime'`, whose message is "Time set on 3 items."
  - `openSelectionDate(view)` in `src/view/selection-date.ts`, which `pickDate` calls;
    `refreshSelectionDate(view)`, which `syncSelectionBar` calls after every render: it shows the
    lines as they now read, and closes the modal once the selection is empty; and
    `closeSelectionDate(view)`, which the view's `onClose` calls.

- [ ] **Step 1: Write the failing tests**

```ts
test('commonTime reads the dated items\' times', () => {
	const text = '- [ ] a ⏳ 2026-12-04 ⏰ 2026-12-04 18:00\n- [ ] b ⏳ 2026-12-05 ⏰ 2026-12-05 18:00\n- [ ] c ⏳ 2026-12-04\n- [ ] d\n- [ ] e ⏳ 2026-12-04 ⏰ 2026-12-04\n';
	expect(commonTime(text, 0, [0, 1, 3], '09:00')).toEqual({ kind: 'same', time: '18:00' });
	expect(commonTime(text, 0, [2, 3], '09:00')).toEqual({ kind: 'none' });
	expect(commonTime(text, 0, [0, 2], '09:00')).toEqual({ kind: 'mixed' });
	expect(commonTime(text, 0, [0, 4], '18:00')).toEqual({ kind: 'same', time: '18:00' });
});
```

  and in `tests/view/date-modal.test.ts`: "a day sets every item's date and leaves it open",
  "Add time gives every item the default time, and today to one with no date", "a typed time sets
  it on every item", "× removes every item's time", "shows Mixed when the times differ", "shows the
  shared time with ×", "closes once the selection is empty", "closes with the view", "on a phone
  or tablet shows Mixed after the label", and Add time and × handing their focus on; and in
  `tests/view/selection-bar.test.ts`, "a sync refreshes an open Set date"; and in
  `tests/core/group-menu.test.ts`, `changeMessage('setTime', { changed: 4, skipped: 0 })` is "Time
  set on 4 items.". The Task 4 test "a day sets it and closes" becomes the first of these.

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run tests/core/group-edits.test.ts tests/core/group-menu.test.ts tests/view/date-modal.test.ts tests/view/selection-bar.test.ts`
Expected: FAIL.

- [ ] **Step 3: Move the time row** into `src/view/time-row.ts`, run `npm test`, and commit it
  alone: "Move the date selector's time row into a module of its own".

- [ ] **Step 4: Implement `commonTime`, `'setTime'` and the modal.** Each control writes once
  through `queueGroupAction` on `view.selection.lines()`, as `changeSelection` does: a day with
  `moveWhen`; Add time and a time with `setTime`, after `moveWhen` to today on a line with no
  When; × with `setReminder(line, null)`. On desktop the time is a text field read with
  `typedTime` on `change` and on Enter; on `Platform.isMobile` it's `<input type="time">`, whose
  empty value writes nothing. Text that names no time shows the items' time again.

- [ ] **Step 5: Run every check**

Run: `npm test && npm run lint && npm run build && node scripts/check-docs.mjs`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src tests styles.css
git commit -m "Set a time on a selection's items from its Set date, which stays open"
```

- [ ] **Step 7: Check by hand** on macOS, an iPhone, an iPad and the Android emulator, and on iOS
  that opening the empty time input of a mixed selection writes nothing: a selection with one shared
  time, mixed times and none; a day, Add time, a typed time and × each set every item, and the
  modal stays open; Undo takes back one choice.
