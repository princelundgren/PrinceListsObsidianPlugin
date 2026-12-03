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
- **No secrets in the vault:** toggle, provider, server URL, user name, confirmed hosts, chosen
  calendar, record, and secret key name live in `app.saveLocalStorage` (per device, per vault);
  the password lives in `app.secretStorage` via `SettingSecretControl`. Never write credentials to
  `data.json`.
- **Every request goes through `requestUrl` with `throw: false` and `https://` only**, raced against
  a 30-second timer, gated by confirmed hosts before `Authorization` is sent. No Node.js or
  Electron APIs in `src/`.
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
2. **Pre-send host confirmation:** a discovered host other than the entered server pauses/aborts
   *before* `requestUrl` sends `Authorization`, and confirmed hosts are persisted per device.
3. **Date-independent repeat projection:** ticked repeating items project their next repeat from
   the line text alone (never `now`), so devices in different time zones write identical events.
4. **Write-ahead safety & late replies:** local-storage write failure stops a check before any
   network request; per-event in-flight tracking prevents late replies from clearing `inDoubt`.
5. **Default-hour updates vs normal updates:** normal updates on `atDefaultHour` events compare by
   day only (edge 23), while local `defaultReminderTime` changes pass `forceDefaultHour: true`
   through `mergeEventIcs` and `updateEvent` (edge 24).
6. **Alarm preservation:** updating an event keeps third-party properties and user alarms; moving
   the alert time drops `ACKNOWLEDGED` and any snooze alarm whose `RELATED-TO` matches `pl1-alarm`.
7. **No personal details** in code, tests, docs, commits, or PR descriptions.

---

### Task 1: Pure reminder extraction, `pl1-` IDs, and record diffing

**Files:**
- Modify: `src/core/repeat-line.ts` (export pure `nextRepeatLine(line: string): string | null`)
- Create: `src/core/calendar-items.ts`, `src/core/calendar-diff.ts`
- Test: `tests/core/repeat-line.test.ts`, `tests/core/calendar-items.test.ts`,
  `tests/core/calendar-diff.test.ts`

**Interfaces:**
- Produces, in `src/core/repeat-line.ts`:
  - `nextRepeatLine(line: string): string | null`: computes the line written on its next repeat
    date from the line text alone (using `comebackOf` and `withReminderMoved`, without comparing
    against `now`, and returning `null` when `tickDay === null` or the item isn't a ticked
    repeating item that comes back). Every device reads the same line the same way regardless of
    local clock or time zone (edge cases 4, 8, 9).
- Produces, in `src/core/calendar-items.ts`:
  - `interface DesiredEvent`: `{ id: string; summary: string; day: string; time: string; atDefaultHour: boolean; description: string; pastDays: number }`
  - `eventIdInput(calendarId: string, filePath: string, plainTitle: string, occurrence: number): string`:
    joins fields with `\0` (NUL). `plainTitle` is `splitStar(parts.title).plain` (the item's title
    as written in the line without its star, so starring/unstarring never changes the ID). The
    event ID is `pl1-${sha256LowercaseHex}`.
  - `extractCalendarItems(params: { filePath: string; text: string; contentStart: number; defaultHour: string; calendarId: string; vaultName: string; today: string; hash: (input: string) => Promise<string> }): Promise<DesiredEvent[]>`:
    - Open items with a valid `⏰` (at its time, or `defaultHour` when date-only) or a `When` (at
      `defaultHour`).
    - Ticked repeating items projected via `nextRepeatLine(line)` without writing the file.
    - Counts duplicate-title `occurrence` index using `splitStar(parts.title).plain` across all
      items in the file (ticked and archived included) so ticking never renumbers siblings (edge 2).
    - Computes `pastDays = daysFrom(day, today)` (positive for past days).
    - Summary is `plainTitle` (plain text) or `"Untitled item"` when empty; `description` holds
      `obsidian://open?vault=<encoded>&file=<encoded>`.
- Produces, in `src/core/calendar-diff.ts`:
  - `interface RecordedEvent`: `{ id: string; summary: string; day: string; time: string; atDefaultHour: boolean; description: string; inDoubt?: boolean; refused?: boolean }`
  - `interface ServerEventSummary`: `{ id: string; summary: string; day: string; time: string; description: string; triggerSeconds: number | null; hasAlarm: boolean }`
  - `type CalendarRecord = Record<string, Record<string, RecordedEvent>>` (keyed by file path,
    then event ID; empty `{}` marks a known file with no events).
  - `type SyncOp = { kind: 'create'; event: DesiredEvent } | { kind: 'update'; event: DesiredEvent } | { kind: 'delete'; id: string }`
  - `diffFileEvents(desired: DesiredEvent[], recorded: Record<string, RecordedEvent> | undefined, options?: { forceDefaultHour?: boolean }): SyncOp[]`:
    - Skips creating an event with `pastDays > 2` (edge case 5), while keeping already-recorded
      past events synced.
    - Compares `atDefaultHour` events by day only unless `forceDefaultHour` is true (edges 23, 24);
      switching between default hour and explicit `⏰` at the same hour still counts as a change.
    - Treats `inDoubt` events as always different (edge case 15) and skips `refused` events until
      their desired values change.
  - `diffServerEvents(desiredAll: DesiredEvent[], serverEvents: ServerEventSummary[]): SyncOp[]`:
    used for first sign-in and "Send all reminders again". Ignores non-`pl1-` server events, skips
    creating events with `pastDays > 2` unless already on the server, compares `atDefaultHour`
    events by day only, and checks `hasAlarm && triggerSeconds === 0`.

- [ ] **Step 1:** Write failing unit tests in `tests/core/repeat-line.test.ts`,
  `tests/core/calendar-items.test.ts`, and `tests/core/calendar-diff.test.ts` covering
  `nextRepeatLine` (including future repeats and `tickDay === null`), star-invariant IDs,
  duplicate-title numbering, >2-day past cutoff, default-hour day-only comparison, `inDoubt`,
  `refused`, non-`pl1-` preservation, and server reconciliation.
- [ ] **Step 2:** Update `src/core/repeat-line.ts` and implement `src/core/calendar-items.ts` and
  `src/core/calendar-diff.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 2: iCalendar serialization, parsing, and alarm-preserving merge

**Files:**
- Modify: `package.json`, `package-lock.json`, `THIRD_PARTY_NOTICES` (add `ical.js` MPL-2.0
  notice), `AGENTS.md` (add `ical.js` to runtime dependencies)
- Create: `src/core/calendar-ics.ts`
- Test: `tests/core/calendar-ics.test.ts`

**Interfaces:**
- Produces, in `src/core/calendar-ics.ts`:
  - `ALARM_UID = 'pl1-alarm'`
  - `buildEventIcs(event: DesiredEvent, now?: Date): string`: builds `VCALENDAR` / `VEVENT` with
    floating `DTSTART` (`ICAL.Timezone.localTimezone`, no `TZID`, no `Z`), `DURATION:PT15M`,
    `TRANSP:TRANSPARENT`, `SUMMARY`, `DESCRIPTION`, and one `VALARM` (`ACTION:DISPLAY`,
    `TRIGGER:PT0S`, `DESCRIPTION`, `UID:pl1-alarm`).
  - `parseEventIcs(ics: string): ServerEventSummary | null`: reads `id` (`UID`), `summary`, `day`,
    `time`, `description`, `triggerSeconds`, and `hasAlarm` (whether `pl1-alarm` exists).
  - `mergeEventIcs(existingIcs: string, desired: DesiredEvent, options?: { forceDefaultHour?: boolean; now?: Date }): { ics: string; changed: boolean }`:
    updates only PrinceLists' fields (`SUMMARY`, `DTSTART`, `DESCRIPTION`, and `pl1-alarm`'s
    `TRIGGER`/`DESCRIPTION`), preserving extra properties and user alarms. For `desired.atDefaultHour`
    with `!options?.forceDefaultHour`, compares only the day and leaves `DTSTART`'s existing hour
    (and `ACKNOWLEDGED`/snooze alarms) untouched (edge 23). When `DTSTART` moves on an event where
    a calendar app replaced `DURATION` with `DTEND`, replaces `DTEND` with `DURATION:PT15M` (RFC
    5545 forbids both). Recreates `pl1-alarm` if deleted in the calendar app. When `DTSTART` or
    `TRIGGER` changes, removes `ACKNOWLEDGED` from `pl1-alarm` and removes any snooze `VALARM`
    with `RELATED-TO: pl1-alarm` (edge 22). Returns `changed: false` when nothing PrinceLists owns
    differs.

- [ ] **Step 1:** Install `ical.js`, update `THIRD_PARTY_NOTICES` and `AGENTS.md`, and write
  failing tests in `tests/core/calendar-ics.test.ts` (floating time, >75-octet Unicode/emoji
  folding, commas/semicolons/newlines, `forceDefaultHour` false vs true, `DTEND` cleanup,
  recreating missing `pl1-alarm`, extra-alarm preservation, snooze/dismiss cleanup on move).
- [ ] **Step 2:** Implement `src/core/calendar-ics.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 3: CalDAV provider interface, `tsdav` client over `requestUrl`, and mock server tests

**Files:**
- Modify: `package.json`, `package-lock.json`, `THIRD_PARTY_NOTICES` (add `tsdav` MIT notice and
  check all bundled transitive dependencies such as `debug`, `ms`, `xml-js`, `sax`), `AGENTS.md`
  (add `tsdav` to runtime dependencies)
- Create: `src/obsidian/calendar-provider.ts`, `src/obsidian/caldav-fetch.ts`,
  `src/obsidian/caldav-client.ts`
- Test: `tests/obsidian/caldav-client.test.ts`

**Interfaces:**
- Produces, in `src/obsidian/calendar-provider.ts`:
  - `interface PrinceListsCalendar`: `{ url: string; id: string; displayName: string }` where `id`
    is the `princelists-<random>` path segment extracted identically on create and list (edges 1,
    3, 29).
  - `interface CalendarProvider`: `discover()`, `listPrinceListsCalendars()`,
    `createCalendar(displayName): Promise<PrinceListsCalendar>`, `deleteCalendar(url)`,
    `calendarExists(url)`, `listEvents(calendarUrl): Promise<ServerEventSummary[]>`,
    `createEvent(calendarUrl, event)`, `updateEvent(calendarUrl, event, options?: { forceDefaultHour?: boolean })`,
    `deleteEvent(calendarUrl, id)`.
  - `class CalendarRequestError extends Error` with `kind: 'unauthorized' | 'calendar-missing' | 'event-refused' | 'rate-limited' | 'host-declined' | 'transient'` and optional `retryAfterMs`.
- Produces, in `src/obsidian/caldav-fetch.ts`:
  - `createRequestUrlFetch(options: { allowedHosts: Set<string>; confirmHost?: (host: string) => Promise<boolean>; timeoutMs?: number }): typeof fetch`:
    enforces `https://`, checks `allowedHosts` *before* calling `requestUrl` (calling `confirmHost`
    for any new discovered host and throwing `CalendarRequestError('host-declined')` if refused so
    `Authorization` is never sent to an unconfirmed host), wraps `requestUrl({ throw: false })`,
    normalizes `Headers`, uses `null` body for `204`/`205`/`304`, and races a 30-second timeout.
- Produces, in `src/obsidian/caldav-client.ts`:
  - `class CalDavProvider implements CalendarProvider` built on `tsdav`'s `DAVClient` (`authMethod: 'Basic'`).
  - Uses `${calendarUrl}${id}.ics` for event URLs and `MKCALENDAR` with
    `supported-calendar-component-set` (`VEVENT` only).
  - Handles all verified iCloud behaviors:
    - `createEvent`: `If-None-Match: *`; `412` falls through to `updateEvent` (edge 1); `404`/`409`
      checks `calendarExists` (depth-0 `PROPFIND`) for edge 19.
    - `updateEvent`: `GET` → `mergeEventIcs(..., options)` → if `!changed`, returns without `PUT`
      (edge 1); otherwise `PUT` with `If-Match`, retrying up to 3 times on `412`; if `GET` returns
      `404`, checks `calendarExists` and either throws `calendar-missing` or falls through to
      `createEvent` (handles iCloud Check 11).
    - `deleteEvent`: `DELETE`; `404` or `409` checks `calendarExists`; `204` succeeds (handles
      iCloud Check 12).
    - `listEvents`: `fetchCalendarObjects({ useMultiGet: false })`; `404` checks `calendarExists`.
    - `401` → `unauthorized`; `429`/`503` → `rate-limited` with `Retry-After`; other `4xx` →
      `event-refused`; `5xx`/timeout/network → `transient`.

- [ ] **Step 1:** Install `tsdav`, update `THIRD_PARTY_NOTICES` (including transitive bundled
  packages) and `AGENTS.md`, and write automated tests in `tests/obsidian/caldav-client.test.ts`
  using a `vi.mock('obsidian')` in-memory CalDAV server covering pre-send host confirmation (both
  accepted and declined), `MKCALENDAR`, `If-None-Match: *`, `If-Match` retry loop, `changed: false`
  skip, iCloud Check 11 (`412` on deleted event), iCloud Check 12 (`204` on `DELETE` in deleted
  calendar), `409` on delete, `401`, `429` with `Retry-After`, `5xx`, `4xx` refusal, and 30-second
  timeout.
- [ ] **Step 2:** Implement `src/obsidian/calendar-provider.ts`, `src/obsidian/caldav-fetch.ts`,
  and `src/obsidian/caldav-client.ts`.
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
    `serverUrl`, `username`, `passwordSecretKey`, `allowedHosts`, `calendarUrl`, `calendarId`,
    `calendarName`, and the write-ahead `CalendarRecord`, plus `isCalendarEnabled(app)` helper.
- Produces, in `src/obsidian/calendar-sync.ts`:
  - `class CalendarSyncEngine`:
    - Single-flight queue: only one check runs at a time; files dirtied mid-check re-run after.
    - Write-ahead `inDoubt` + per-event in-flight epoch counter: marks events `inDoubt` before
      sending (aborting before any network call if local-storage write fails); a reply never clears
      `inDoubt` while an earlier request for that event is unanswered, and a late reply after
      timeout leaves it `inDoubt` and schedules retries (edge 15).
    - Failure backoff: any check that fails or leaves an event `inDoubt` schedules retries at `1m`,
      `5m`, `15m`, then every `15m` (or longer if `Retry-After` asks), stopping on first success,
      `401` (edge 18), or `calendar-missing` (edge 19); one notice per outage (edge 20).
    - `4xx` `event-refused`: records the event as `refused`, shows one notice naming the item's
      summary, and continues with the file's other events.
    - `syncFile(path)`: skips files whose `metadataCache.getFileCache(file)` is `null` during
      startup catch-up (leaving their record intact until `changed` fires); if a recorded file
      loses `princelists: true`, treats `desired` as `[]`, deletes its events, and drops its record
      entry (edge 6).
    - `syncAll(options?: { forceDefaultHour?: boolean })`: if `enabled` is true with a chosen
      calendar but no record (local storage cleared), triggers first-sign-in reconciliation.
    - `handleRename(oldPath, newPath, isFolder)`: updates a renamed file or, for a folder, every
      recorded path under `oldPath + '/'` and every list under `newPath`.
    - `handleDelete(path)`, `inspectFirstSignIn()`, `applyFirstSignIn(mode: 'send' | 'keep')`,
      `sendAllAgain()`, `turnOff(deleteCalendar: boolean)`, and `dispose()` (cancels retry and
      debounce timers on plugin unload).

- [ ] **Step 1:** Write comprehensive automated tests in `tests/obsidian/calendar-sync.test.ts`
  against a fake `CalendarProvider` covering all 33 edge cases (write-ahead recovery, late replies,
  unindexed startup files, non-list transition, folder rename, file restore, lost-record recovery,
  default-hour change, `401` stop, deleted calendar stop, `4xx` refusal notice, `429`/`5xx`
  backoff, one-notice-per-outage, turn-off delete offer, `dispose()` timer cleanup).
- [ ] **Step 2:** Implement `src/obsidian/calendar-store.ts` and `src/obsidian/calendar-sync.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 5: Reminders settings UI (four-provider guided setup), modals, and plugin wiring

**Files:**
- Create: `src/obsidian/calendar-settings.ts`, `src/obsidian/calendar-events.ts`,
  `src/view/calendar-modals.ts`
- Modify: `src/obsidian/settings.ts`, `src/main.ts`, `src/view/write.ts`, `src/view/list-view.ts`,
  `styles.css`
- Test: `tests/obsidian/calendar-settings.test.ts`

**Interfaces:**
- Produces, in `src/obsidian/calendar-settings.ts`:
  - Declarative **Reminders** controls in `PrinceListsSettingTab`:
    - Default reminder time (`data.json`, already present).
    - **Calendar alerts** toggle (off by default, per device). Turning it off intercepts
      `setControlValue` to open `ConfirmTurnOffModal` (edge 25), keeping `enabled: true` and
      calling `this.update()` to revert the toggle if canceled or if calendar deletion fails.
    - **Calendar provider** dropdown (`Apple iCloud Calendar`, `Fastmail`, `Nextcloud`, `Custom
      CalDAV server`): hides and auto-fills `https://caldav.icloud.com/` for iCloud and
      `https://caldav.fastmail.com/` for Fastmail; shows `Server URL` for Nextcloud and Custom;
      any existing stored `serverUrl` with no `provider` opens as Custom; refreshes via
      `this.update()`.
    - Provider-specific labels and guided app-password descriptions, plus plain-language disclosure
      of app-password scope and shared Obsidian secret storage.
    - `SettingSecretControl` password input.
    - **Sign in** button (disabled while the toggle is off; runs discovery with pre-send
      `ConfirmDiscoveredHostsModal`, `ChooseCalendarModal` asking before creating a second
      `princelists-` calendar, and `FirstSignInDiffModal`).
    - **Send all reminders again** button (with `ConfirmSendAllModal`).
  - `PrinceListsSettingTab` overrides both `getControlValue` and `setControlValue` so calendar keys
    route to `calendar-store.ts` without calling `super` (never touching `data.json`).
- Produces, in `src/obsidian/calendar-events.ts`:
  - `registerCalendarEvents(plugin, syncEngine)`: keeps `src/main.ts` under 300 lines; registers
    `onLayoutReady` startup catch-up, `vault` `create`/`rename`/`delete`, `metadataCache`
    `changed`, and debounced `visibilitychange` (`visible`) + `window` `focus` + `pageshow` via
    `registerEvent`/`registerDomEvent`.
- Produces, in `src/view/calendar-modals.ts`:
  - `ConfirmDiscoveredHostsModal`, `ChooseCalendarModal`, `FirstSignInDiffModal`,
    `ConfirmSendAllModal`, `ConfirmTurnOffModal` (all Obsidian `Modal` subclasses, sentence case,
    mobile-friendly).
- Modifies `src/main.ts`, `src/view/write.ts`, `src/view/list-view.ts`:
  - Hooks view writes (`writeAction` and `TextFileView.save()`) into `syncEngine.syncFile`.
  - Triggers `syncEngine.syncAll({ forceDefaultHour: true })` **only** in
    `settingChanged('defaultReminderTime')`, never in `onExternalSettingsChange()`.
  - Registers `"Send all reminders again"` command (no default hotkey) and calls
    `syncEngine.dispose()` in `onunload()`.

- [ ] **Step 1:** Write tests in `tests/obsidian/calendar-settings.test.ts` for provider presets,
  Custom fallback for existing `serverUrl`, `getControlValue`/`setControlValue` routing to local
  storage (never `data.json`), toggle-off revert on cancel/delete failure, and sign-in modal flows.
- [ ] **Step 2:** Implement `src/obsidian/calendar-settings.ts`, `src/obsidian/calendar-events.ts`,
  `src/view/calendar-modals.ts`, and wire `src/obsidian/settings.ts`, `src/main.ts`,
  `src/view/write.ts`, and `src/view/list-view.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 6: Card reminder status notes

**Files:**
- Create: `src/view/card-reminder-note.ts` (keeps `src/view/card.ts` under ~300 lines)
- Modify: `src/view/card.ts`, `styles.css`
- Test: `tests/view/card-reminder-note.test.ts`

**Interfaces:**
- Shows a muted status note on an open card when applicable (precedence: outside-vault >
  calendar-off > past-time, comparing past against local time for open items):
  - A dated item in a list opened from outside the vault (`view.file?.parent === null`) while
    `isCalendarEnabled(view.app)` is true: says items in a list outside the vault don't reach the
    calendar (edge case 32).
  - A `⏰` while `!isCalendarEnabled(view.app)`: says it alerts only once the calendar is turned
    on.
  - A `⏰` time in the past: says it won't alert.

- [ ] **Step 1:** Write failing DOM tests in `tests/view/card-reminder-note.test.ts` (`jsdom`)
  covering all three states and precedence when conditions overlap.
- [ ] **Step 2:** Implement `src/view/card-reminder-note.ts`, wire into `src/view/card.ts`, and
  style with Obsidian CSS variables only (no `:has()`).
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.
  Expected: all pass.

---

### Task 7: Docs, `SECURITY.md`, `README.md`, `AGENTS.md`, and live verification

**Files:**
- Modify: `README.md` (single-line paragraphs: "Private" line, network disclosure, calendar account
  requirement, Full feature list, Good to know: turn calendar off before turning PrinceLists off
  and tick repeating items with a time in PrinceLists, License bundled packages matching
  `THIRD_PARTY_NOTICES`)
- Modify: `SECURITY.md` (network requests when calendar is on, stored secret-storage password, and
  `requestUrl` redirect trust model)
- Modify: `AGENTS.md` (update "Calendar reminders are being built" to present tense)
- Modify: `docs/superpowers/specs/2026-10-20-prince-lists-design.md` (update "being built" / "Once
  built" calendar reminders passages to present tense)
- Modify: `docs/superpowers/specs/2026-12-01-calendar-reminders-design.md` (`status: live`,
  `verified` date, and Risk 2 live alert results once checked)

- [ ] **Step 1:** Update all five docs cleanly and run `node scripts/check-docs.mjs`.
- [ ] **Step 2:** Run `npm run lint`, `npm run build`, and `npm test`.
- [ ] **Step 3 (maintainer):** Install in a test vault on macOS and iPhone, sign in with Apple
  iCloud Calendar using the guided setup, verify real floating-time alert delivery, snooze, dismiss,
  and move (completing Risk 2), and verify on Android emulator.
