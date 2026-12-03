# Calendar Sync and Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sync every dated item (and ticked repeating item's next repeat) to a vault-owned CalDAV
calendar so the user's calendar app alerts on every device, with Obsidian closed, guided by a
four-provider setup (**Apple iCloud Calendar**, **Fastmail**, **Nextcloud**, **Custom CalDAV
server**).

**Architecture:** Pure reminder extraction, `pl1-` ID hashing inputs, diffing, and iCalendar
building/merging live in `src/core/` with full Vitest coverage. CalDAV transport sits behind a
provider-agnostic `CalendarProvider` interface in `src/obsidian/`, implemented with `tsdav` over a
`requestUrl`-backed `fetch` and `ical.js` (both verified by the risk-check spike on macOS desktop,
iPhone iOS, Android 16, and the Obsidian directory scanner). A single-flight sync engine maintains a
write-ahead per-device record in `app.saveLocalStorage`, runs zero requests while the calendar
toggle is off, and never writes list files. Settings use `SettingSecretControl` and per-device local
storage so credentials never enter `data.json` or the vault.

**Tech Stack:** TypeScript, Obsidian API (`requestUrl`, `SettingSecretControl`, `app.secretStorage`,
`app.saveLocalStorage`, `app.loadLocalStorage`, `Modal`, `Notice`), `tsdav`, `ical.js`, Web Crypto
(`window.crypto.subtle.digest`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-calendar-reminders-design.md`, "The calendar",
"An event", "Requests", "Keeping the calendar in step", "Edge cases", "Privacy and security", and
"Risks to check before building" (checked 2026-12-03).

## Global Constraints

- **Off by default; zero requests while off:** someone who never turns the calendar on gets no
  network requests.
- **No secrets in the vault:** toggle, provider, server URL, user name, chosen calendar, record,
  and secret key name live in `app.saveLocalStorage` (per device, per vault); the password lives in
  `app.secretStorage` via `SettingSecretControl`. Never write credentials to `data.json`.
- **Every request goes through `requestUrl` with `throw: false` and `https://` only**, raced against
  a 30-second timer. No Node.js or Electron APIs in `src/`.
- **Never call `String.prototype.normalize` in `src/`:** risk 5 confirmed Obsidian exposes NFC
  `file.path` on macOS and iOS.
- **No background writes to list files:** a check writes only to the calendar and the local-storage
  record.
- **Keep each file under ~300 lines**; one task per pull request; tabs and single quotes; sentence
  case for UI text; Obsidian CSS variables and Lucide icons only; no `:has()`.
- **Verified iCloud protocol facts from the risk-check spike (2026-12-03):**
  - Check 11: `PUT` with `If-Match` to a deleted event returns `412` (not `404`), while `DELETE`
    returns `404`.
  - Check 12: after a calendar is deleted (`204`), depth-0 `PROPFIND`, `PUT`, and `REPORT` return
    `404`, while `DELETE` of an event returns `204`.
  - On iOS, `visibilitychange` did not fire on Home-screen background/return, so resume catch-up
    combines `visibilitychange` (`visible`), `window` `focus`, and `pageshow` behind one debounced
    handler.

## Review Focus

1. **All 33 edge cases** from the design spec have automated unit/integration tests in `tests/`.
2. **Write-ahead safety:** local-storage write failure stops a check before any network request;
   abandoned or crashed requests leave events `inDoubt` so the next check recovers.
3. **iCloud 412/204 handling:** an update receiving `412` re-fetches (`GET`); if `GET` returns
   `404`, it checks calendar existence (depth-0 `PROPFIND`) and either stops for edge 19 or
   recreates the event.
4. **Alarm preservation:** updating an event keeps third-party properties and user alarms; moving
   the alert time drops `ACKNOWLEDGED` and any snooze alarm whose `RELATED-TO` matches `pl1-alarm`.
5. **No personal details** in code, tests, docs, commits, or PR descriptions.

---

### Task 1: Pure reminder extraction, `pl1-` IDs, and record diffing

**Files:**
- Create: `src/core/calendar-items.ts`, `src/core/calendar-diff.ts`
- Test: `tests/core/calendar-items.test.ts`, `tests/core/calendar-diff.test.ts`

**Interfaces:**
- Produces, in `src/core/calendar-items.ts`:
  - `interface DesiredEvent`: `{ id: string; summary: string; day: string; time: string; atDefaultHour: boolean; description: string; pastDays: number }`
  - `eventIdInput(calendarId: string, filePath: string, rawTitle: string, occurrence: number): string`: joins fields with `\0` (NUL).
  - `extractCalendarItems(params: { filePath: string; text: string; contentStart: number; defaultHour: string; calendarId: string; vaultName: string; today: string; hash: (input: string) => Promise<string> }): Promise<DesiredEvent[]>`:
    - Open items with a valid `⏰` (at its time, or `defaultHour` when date-only) or a `When` (at `defaultHour`).
    - Ticked repeating items that `comeBack` would bring back: computes the next reminder from the line text alone without writing the file (edge cases 8, 9).
    - Counts duplicate-title occurrence index across all items in the file (ticked and archived included) so ticking never renumbers siblings (edge case 2).
    - Strips star from summary; uses `"Untitled item"` when empty; builds `obsidian://open?vault=...&file=...` description.
- Produces, in `src/core/calendar-diff.ts`:
  - `interface RecordedEvent`: `{ id: string; summary: string; day: string; time: string; atDefaultHour: boolean; description: string; inDoubt?: boolean; refused?: boolean }`
  - `type CalendarRecord = Record<string, Record<string, RecordedEvent>>` (keyed by file path, then event ID; empty `{}` marks a known file with no events).
  - `type SyncOp = { kind: 'create'; event: DesiredEvent } | { kind: 'update'; event: DesiredEvent } | { kind: 'delete'; id: string }`
  - `diffFileEvents(desired: DesiredEvent[], recorded: Record<string, RecordedEvent> | undefined, options?: { forceDefaultHour?: boolean }): SyncOp[]`:
    - Skips creating an event with `pastDays > 2` (edge case 5), while keeping already-recorded past events synced.
    - Compares `atDefaultHour` events by day only unless `forceDefaultHour` is true (edge cases 23, 24); switching between default hour and explicit `⏰` at the same hour still counts as a change.
    - Treats `inDoubt` events as always different (edge case 15) and skips `refused` events until their desired values change.
  - `diffServerEvents(desiredAll: DesiredEvent[], serverEvents: ServerEventSummary[]): SyncOp[]`: used for first sign-in and "Send all reminders again".

- [ ] **Step 1:** Write failing unit tests in `tests/core/calendar-items.test.ts` and
  `tests/core/calendar-diff.test.ts` covering extraction, `comeBack` next-repeat projection,
  duplicate-title numbering, >2-day past cutoff, default-hour day-only comparison, `inDoubt`,
  `refused`, and server reconciliation.
- [ ] **Step 2:** Implement `src/core/calendar-items.ts` and `src/core/calendar-diff.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 2: iCalendar serialization, parsing, and alarm-preserving merge

**Files:**
- Modify: `package.json`, `package-lock.json`, `THIRD_PARTY_NOTICES` (add `ical.js` MPL-2.0 notice)
- Create: `src/core/calendar-ics.ts`
- Test: `tests/core/calendar-ics.test.ts`

**Interfaces:**
- Produces, in `src/core/calendar-ics.ts`:
  - `ALARM_UID = 'pl1-alarm'`
  - `buildEventIcs(event: DesiredEvent, now?: Date): string`: builds `VCALENDAR` / `VEVENT` with
    floating `DTSTART` (`ICAL.Timezone.localTimezone`, no `TZID`, no `Z`), `DURATION:PT15M`,
    `TRANSP:TRANSPARENT`, `SUMMARY`, `DESCRIPTION`, and one `VALARM` (`ACTION:DISPLAY`,
    `TRIGGER:PT0S`, `DESCRIPTION`, `UID:pl1-alarm`).
  - `parseEventIcs(ics: string): ParsedCalendarEvent | null`: reads `uid`, `summary`, `day`,
    `time`, `description`, `triggerSeconds`, and alarm metadata.
  - `mergeEventIcs(existingIcs: string, desired: DesiredEvent, now?: Date): { ics: string; changed: boolean }`:
    updates only PrinceLists' fields (`SUMMARY`, `DTSTART`, `DESCRIPTION`, and `pl1-alarm`'s
    `TRIGGER`/`DESCRIPTION`), preserving any extra properties or user alarms; when `DTSTART` or
    `TRIGGER` changes, removes `ACKNOWLEDGED` from `pl1-alarm` and removes any snooze `VALARM` with
    `RELATED-TO: pl1-alarm` (edge case 22).

- [ ] **Step 1:** Install `ical.js`, add its MPL-2.0 notice to `THIRD_PARTY_NOTICES`, and write
  failing tests in `tests/core/calendar-ics.test.ts` (floating time, >75-octet Unicode/emoji
  folding, commas/semicolons/newlines, extra-alarm preservation, snooze/dismiss cleanup on move).
- [ ] **Step 2:** Implement `src/core/calendar-ics.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 3: CalDAV provider interface, `tsdav` client over `requestUrl`, and mock server tests

**Files:**
- Modify: `package.json`, `package-lock.json`, `THIRD_PARTY_NOTICES` (add `tsdav` MIT notice)
- Create: `src/obsidian/calendar-provider.ts`, `src/obsidian/caldav-fetch.ts`,
  `src/obsidian/caldav-client.ts`
- Test: `tests/obsidian/caldav-client.test.ts`

**Interfaces:**
- Produces, in `src/obsidian/calendar-provider.ts`:
  - `interface CalendarProvider`: `discover()`, `listPrinceListsCalendars()`, `createCalendar(name)`,
    `deleteCalendar(url)`, `calendarExists(url)`, `listEvents(calendarUrl)`, `createEvent(...)`,
    `updateEvent(...)`, `deleteEvent(...)`.
  - `class CalendarRequestError extends Error` with `kind: 'unauthorized' | 'calendar-missing' | 'event-refused' | 'rate-limited' | 'transient'` and optional `retryAfterMs`.
- Produces, in `src/obsidian/caldav-fetch.ts`:
  - `createRequestUrlFetch(options: { timeoutMs?: number; onHost?: (host: string) => void }): typeof fetch`:
    enforces `https://`, wraps `requestUrl({ throw: false })`, normalizes `Headers`, uses `null`
    body for `204`/`205`/`304`, and races a 30-second timeout.
- Produces, in `src/obsidian/caldav-client.ts`:
  - `class CalDavProvider implements CalendarProvider` built on `tsdav`'s `DAVClient` (`authMethod: 'Basic'`).
  - Handles all verified iCloud behaviors:
    - `createEvent`: `If-None-Match: *`; `412` falls through to `updateEvent` (edge case 1); `404`/`409` checks `calendarExists` (depth-0 `PROPFIND`) for edge 19.
    - `updateEvent`: `GET` → `mergeEventIcs` → `PUT` with `If-Match`, retrying up to 3 times on `412`; if `GET` returns `404`, checks `calendarExists` and either throws `calendar-missing` or falls through to `createEvent` (handles iCloud Check 11).
    - `deleteEvent`: `DELETE`; `404` checks `calendarExists`; `204` succeeds (handles iCloud Check 12).
    - `listEvents`: `fetchCalendarObjects({ useMultiGet: false })`; `404` checks `calendarExists`.
    - `401` → `unauthorized`; `429`/`503` → `rate-limited` with `Retry-After`; other `4xx` → `event-refused`; `5xx`/timeout/network → `transient`.

- [ ] **Step 1:** Install `tsdav`, add its MIT notice to `THIRD_PARTY_NOTICES`, and write automated
  tests in `tests/obsidian/caldav-client.test.ts` using a `vi.mock('obsidian')` in-memory CalDAV
  server covering discovery, `MKCALENDAR`, `If-None-Match: *`, `If-Match` retry loop, iCloud
  Check 11 (`412` on deleted event), iCloud Check 12 (`204` on `DELETE` in deleted calendar), `401`,
  `429` with `Retry-After`, `5xx`, `4xx` refusal, and 30-second timeout.
- [ ] **Step 2:** Implement `src/obsidian/calendar-provider.ts`, `src/obsidian/caldav-fetch.ts`, and
  `src/obsidian/caldav-client.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 4: Sync engine, write-ahead store, retry backoff, and automated edge-case suite

**Files:**
- Create: `src/obsidian/calendar-store.ts`, `src/obsidian/calendar-sync.ts`
- Test: `tests/obsidian/calendar-sync.test.ts`

**Interfaces:**
- Produces, in `src/obsidian/calendar-store.ts`:
  - `type CalendarProviderPreset = 'icloud' | 'fastmail' | 'nextcloud' | 'custom'`
  - Typed `app.loadLocalStorage` / `app.saveLocalStorage` getters/setters for `enabled`, `provider`,
    `serverUrl`, `username`, `passwordSecretKey`, `calendarUrl`, `calendarId`, `calendarName`, and
    the write-ahead `CalendarRecord`.
- Produces, in `src/obsidian/calendar-sync.ts`:
  - `class CalendarSyncEngine`:
    - Single-flight queue: only one check runs at a time; files dirtied mid-check re-run after.
    - Write-ahead `inDoubt`: marks events `inDoubt` in `calendar-store` before sending; if the
      local-storage write throws, aborts before any network call (edge case 15).
    - Failure backoff: `1m`, `5m`, `15m`, then every `15m` (or longer if `Retry-After` asks),
      stopping on first success, `401` (edge 18), or `calendar-missing` (edge 19); one notice per
      outage (edge 20).
    - `syncFile(path)`, `syncAll(options?: { forceDefaultHour?: boolean })`, `handleRename(oldPath, newPath)`, `handleDelete(path)`, `inspectFirstSignIn()`, `applyFirstSignIn(mode: 'send' | 'keep')`, `sendAllAgain()`, and `turnOff(deleteCalendar: boolean)`.

- [ ] **Step 1:** Write comprehensive automated tests in `tests/obsidian/calendar-sync.test.ts`
  against a fake `CalendarProvider` covering all 33 edge cases (write-ahead recovery, late replies,
  offline/re-enable, folder rename, file restore, default-hour change, `401` stop, deleted calendar
  stop, `429`/`5xx` backoff, one-notice-per-outage, turn-off delete offer).
- [ ] **Step 2:** Implement `src/obsidian/calendar-store.ts` and `src/obsidian/calendar-sync.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 5: Reminders settings UI (four-provider guided setup), modals, and plugin wiring

**Files:**
- Create: `src/obsidian/calendar-settings.ts`, `src/view/calendar-modals.ts`
- Modify: `src/obsidian/settings.ts`, `src/main.ts`, `src/view/list-view.ts` (notify sync engine on
  view writes), `styles.css`
- Test: `tests/obsidian/calendar-settings.test.ts`

**Interfaces:**
- Produces, in `src/obsidian/calendar-settings.ts`:
  - Declarative **Reminders** controls in `PrinceListsSettingTab`:
    - Default reminder time (`data.json`, already present).
    - **Calendar alerts** toggle (off by default, per device).
    - **Calendar provider** dropdown (`Apple iCloud Calendar`, `Fastmail`, `Nextcloud`, `Custom
      CalDAV server`): hides and auto-fills `https://caldav.icloud.com/` for iCloud and
      `https://caldav.fastmail.com/` for Fastmail; shows `Server URL` for Nextcloud and Custom;
      refreshes via `this.update()`.
    - Provider-specific labels and guided app-password descriptions, plus plain-language disclosure
      of app-password scope and shared Obsidian secret storage.
    - `SettingSecretControl` password input.
    - **Sign in** button (runs discovery, host confirmation modal if needed, calendar picker modal,
      and first-sign-in diff modal).
    - **Send all reminders again** button (with confirmation modal).
- Produces, in `src/view/calendar-modals.ts`:
  - `ConfirmDiscoveredHostsModal`, `ChooseCalendarModal`, `FirstSignInDiffModal`,
    `ConfirmSendAllModal`, `ConfirmTurnOffModal` (all Obsidian `Modal` subclasses, sentence case,
    mobile-friendly).
- Modifies `src/main.ts`:
  - Registers `onLayoutReady` startup catch-up + `vault` `create`/`rename`/`delete` +
    `metadataCache` `changed`.
  - Registers debounced resume catch-up on `visibilitychange` (`visible`), `window` `focus`, and
    `pageshow` via `registerDomEvent`.
  - Triggers `syncAll({ forceDefaultHour: true })` when `defaultReminderTime` changes.
  - Registers `"Send all reminders again"` command (no default hotkey).

- [ ] **Step 1:** Write tests for provider presets, `getControlValue`/`setControlValue` routing to
  local storage (never `data.json`), and turn-off/sign-in modal flows.
- [ ] **Step 2:** Implement `src/obsidian/calendar-settings.ts`, `src/view/calendar-modals.ts`, and
  wire `src/obsidian/settings.ts`, `src/main.ts`, and `src/view/list-view.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 6: Card reminder status notes

**Files:**
- Modify: `src/view/card.ts` (or `src/view/card-tools.ts`), `styles.css`
- Test: `tests/view/card-reminder-note.test.ts`

**Interfaces:**
- Shows muted status notes on an open card when applicable:
  - A `⏰` time in the past: says it won't alert.
  - A `⏰` while the calendar is off: says it alerts only once the calendar is turned on.
  - A dated item in a list opened from outside the vault while the calendar is on: says items in a
    list outside the vault don't reach the calendar (edge case 32).

- [ ] **Step 1:** Write failing DOM tests in `tests/view/card-reminder-note.test.ts` (`jsdom`).
- [ ] **Step 2:** Add the card status note rendering and styling (CSS variables only, no `:has()`).
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 7: Docs, `SECURITY.md`, `README.md`, `AGENTS.md`, and live verification

**Files:**
- Modify: `README.md` (single-line paragraphs: "Private" line, network disclosure, calendar account
  requirement, Good to know: turn calendar off before turning PrinceLists off and tick repeating
  items with a time in PrinceLists)
- Modify: `SECURITY.md` (network requests when calendar is on, stored secret-storage password, and
  `requestUrl` redirect trust model)
- Modify: `AGENTS.md` (runtime dependencies: `tsdav`, `ical.js`; latest plan link)
- Modify: `docs/superpowers/specs/2026-12-01-calendar-reminders-design.md` (`status: shipped`,
  `verified` date, and Risk 2 live alert results once checked)

- [ ] **Step 1:** Update all four docs cleanly and run `node scripts/check-docs.mjs`.
- [ ] **Step 2:** Run `npm run lint`, `npm run build`, and `npm test`.
- [ ] **Step 3 (maintainer):** Install in a test vault on macOS and iPhone, sign in with Apple
  iCloud Calendar using the guided setup, verify real floating-time alert delivery, snooze, dismiss,
  and move (completing Risk 2), and verify on Android emulator.
