# Calendar risk checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run the calendar reminders design's five "Risks to check before building" and record
what they found in the design, so the calendar's plan is written from facts.

**Architecture:** A throwaway spike: a local branch of this repository, never merged, whose
`src/spike/` adds a few commands and a settings section for a test server. Each command writes
what it found to a report note of its own device in the test vault. It uses tsdav over a `fetch`
that wraps `requestUrl`, and ical.js, as the design's chosen approach does, so the same code
answers whether that approach works on desktop and both phones; a failing request is tried again
with plain `requestUrl`, to tell a tsdav failure from a `requestUrl` one. The only lasting output
is Task 6's pull request, which records the results in the design. "One task per pull request"
doesn't apply: only Task 6 opens one to merge.

**Tech Stack:** TypeScript, the Obsidian API (`requestUrl`, `SettingSecretControl`,
`app.secretStorage`, `app.saveLocalStorage`, the metadata cache, vault events), tsdav, ical.js,
Web Crypto.

**Spec:** `docs/superpowers/specs/2026-12-01-calendar-reminders-design.md`, "Risks to check before
building", with "The calendar", "An event", "Requests" and "Keeping the calendar in step" for what
each check sends.

## Global Constraints

- **The spike never merges.** Its branch is pushed only for Task 1's review check, and deleted
  in Task 6. Nothing in `src/spike/` reaches `main`.
- **No secrets anywhere in git.** The test password goes in through the spike's
  `SettingSecretControl`, so it lives in Obsidian's secret storage on each device, never in a file.
  Use an app-specific password made for testing, never the account's own password.
- **No account details in anything public.** The design, the pull request and issue comments name
  hosts only: never a URL path, an account's numeric id, a user name, or an account's calendar
  names, and never the Mac's name or local network address; iCloud's discovered hosts are written
  as `*-caldav.icloud.com`. The report notes stay in the test vault.
- **A test vault only,** with made-up lists, on every device (AGENTS.md, "Manual checks run in a
  test vault").
- **The spike writes only to calendars it made,** named `plspike-<random id>/` so the real
  sign-in's `princelists-` filter never offers one, and to its own report notes. It keeps the URL
  of each calendar it makes with `app.saveLocalStorage`, and deletes only those.
- **Every request goes through `requestUrl`,** as the design requires; the spike's `fetch` for
  tsdav wraps it and nothing else.
- **A check that fails is a result, not a bug to fix.** Record it, with the status that showed
  it, and go on to the next check. The design says what each failure changes.
- **Steps marked (maintainer)** need the maintainer's devices, accounts or go.

## Review Focus

1. A failing row read as "tsdav fails" when plain `requestUrl` fails too, or the reverse: every
   failing row has both results (Task 2, Step 2).
2. A redirect result where the second port never saw the request: "no `Authorization` arrived"
   counts only when the request arrived (Task 4).
3. A floating-time result that would pass with the event pinned to the account's zone: the
   iPhone runs in another zone than the desktop that wrote the event (Task 3, Step 4).
4. A Unicode result that never tried a decomposed name, or came from one platform only (Task 5,
   Step 3).
5. A credential or calendar left behind: Task 6 ends with the app-specific password revoked and
   the spike's calendars deleted, checked in the account's own settings.

---

### Task 1: The spike and its build

Risk 1's build bullet: whether a build with tsdav and ical.js bundled passes lint, the build and
the community directory's scanner.

**Files:**
- Create: `src/spike/fetch.ts`, `src/spike/checks.ts`, `src/spike/report.ts`, `src/spike/settings.ts`
- Modify: `src/main.ts` (register the commands and the settings section), `package.json` (add
  `tsdav` and `ical.js` at their latest releases)

**Interfaces:**
- Produces: `requestUrlFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>`
  in `src/spike/fetch.ts`. It calls `requestUrl` with `throw: false`, the method, the body, and
  the headers as a record (`Object.fromEntries(new Headers(init.headers))`, since tsdav passes
  `Headers` objects too). It returns a `Response` with the status, the headers and the body text,
  and a `null` body for 204, 205 and 304, which a `Response` can't carry a body with (its
  constructor takes only 200 to 599, and `requestUrl` returns no 1xx). It
  records each request's method, host, status and duration in milliseconds for the report, and
  any error `requestUrl` throws, with the method and host.
- Produces: `Report` in `src/spike/report.ts`: appends a line per check (`pass`, `fail` or `skip`,
  the check's name, and the status that showed it) to `Calendar checks (<platform>).md`, where
  `<platform>` is `desktop`, `ios` or `android` from `Platform`.
- Produces: a "Calendar checks" settings section with the server (`https://`, or `http://` for
  `localhost` and `127.0.0.1` only, for Task 5's local server), the user name, the password
  through `SettingSecretControl`, and a redirect start URL (Task 4), kept with
  `app.saveLocalStorage` as the design's "Where they're kept" says.
- Produces: the command "Run calendar checks", which Task 2 fills, and "Delete spike calendars",
  which deletes only the calendars this device recorded making. Every command that makes a
  calendar records its URL with `app.saveLocalStorage`, so the list is per device.

- [ ] **Step 1:** On a branch named `spike/calendar-risk-checks` from `main`, add the two packages
  and the files above. "Run calendar checks" builds a `DAVClient` with `fetch: requestUrlFetch`
  and `authMethod: 'Basic'`, calls `login()`, and writes one event with ical.js into the report,
  so both packages are in the bundle from the start.
- [ ] **Step 2:** Run `npm run lint`, `npm run build` and `npm test`.
  Expected: all three pass. A lint error inside a dependency's code is a result, not a fix:
  record it.
- [ ] **Step 3 (maintainer's go):** Push the branch and open a draft pull request titled "Spike:
  calendar risk checks (won't merge)", so the Obsidian review check runs. Record its errors and
  warnings, then close the pull request without merging.
- [ ] **Step 4:** Install the build in a test vault on desktop with
  `npm run install-vault -- <test vault>`, turn it on and run the command.
  Expected: the report shows `login` passing.

### Task 2: CalDAV on desktop

Risk 1's requests, `If-Match`, `If-None-Match` and `MKCALENDAR`'s address, against iCloud from
desktop Obsidian, and the replies the design's error rules depend on.

**Files:**
- Modify: `src/spike/checks.ts`

**Interfaces:**
- Consumes: `requestUrlFetch`, `Report` (Task 1).

- [ ] **Step 1:** "Run calendar checks" runs these, in order, each a row in the report. Event IDs
  are `pl1-` and 64 random hex characters, stored at the ID plus `.ics`, with the event's `UID`
  the same ID. Events other than Task 3's are a year ahead, so no device alerts for them.

  | # | Check | Passes when |
  |---|---|---|
  | 1 | `login()` and `fetchCalendars()` | It lists the account's calendars; record only how many, and the hosts discovery named. |
  | 2 | `makeCalendar` at `plspike-<random id>/` under the calendar home, with a display name and `supported-calendar-component-set` VEVENT | 201. |
  | 3 | A `PROPFIND` of depth 0 at that URL, and `fetchCalendars()` again | 207 for that URL; the list holds it at the same URL, trailing slash aside, with its display name and only VEVENT. |
  | 4 | Create an event with `createCalendarObject` (`If-None-Match: *`): floating time, 15 minutes long, `TRANSP:TRANSPARENT`, one display alarm at its start with a fixed `UID`, written with ical.js | 201 or 204; record whether an `ETag` came. |
  | 5 | The same create again | 412. |
  | 6 | A `GET` of the event | `DTSTART` has no `TZID` and no `Z`; `TRANSP` and the alarm's `UID` are the ones sent. Keep its `ETag`. |
  | 7 | Two `updateCalendarObject` calls with `If-Match`: the first with check 6's `ETag`, the second with that same, now old, `ETag` | The first is 204 or 201, the second 412. |
  | 8 | `fetchCalendarObjects` with `useMultiGet: false`, one `calendar-query` `REPORT` | It returns the event with its data. |
  | 9 | Create a second event, `DELETE` it, then `GET` it | 204, then 404. |
  | 10 | An event whose title runs past 75 octets with an emoji where ical.js folds the line, and a comma, a semicolon and a line break in it; then a `GET` | The summary reads back the same. |
  | 11 | A `PUT` with `If-Match` to the event deleted in check 9, and a `DELETE` of it again | Record both statuses. |
  | 12 | `DELETE` the spike's calendar, then a depth-0 `PROPFIND`, a `PUT`, a `REPORT` and a `DELETE` to it | Record each status: they decide whether the design finds edge 19 or marks events refused. |
  | 13 | SHA-256 through `crypto.subtle.digest` of a fixed test string, as hex | Record the hex; every platform gives the same. |

- [ ] **Step 2:** For any row that fails, the check sends the same request again with plain
  `requestUrl`, built by hand (a raw `PROPFIND`, `REPORT`, `MKCALENDAR`, `PUT`, `GET` or
  `DELETE`), and records both results. Only "plain works, tsdav fails" counts as a tsdav failure.
- [ ] **Step 3:** Rebuild, install and run the command on desktop against iCloud.
  Expected: a row per check, each with its duration; record them.

### Task 3: Phones

Risk 1 on an iPhone and the Android emulator, the date selector's time list and week start (also
on an iPad), and risk 2's alert, alarm `UID` and floating time on the phone.

**Files:**
- Modify: `src/spike/checks.ts`, `src/spike/settings.ts`

**Interfaces:**
- Consumes: Task 2's checks.
- Produces: commands "Make alert events", "Read alert events" and "Move the dismissed alert",
  which keep their calendar's URL and their two event IDs with `app.saveLocalStorage`, which is
  per device, so all three run on the Mac; and a "Try the date selector" command.

- [ ] **Step 1:** Add the "Try the date selector" command, run from a list rather than from
  Settings, which is already a modal on a phone. On a phone it opens a `Modal`, as the repeat
  popover does (`src/view/card-repeat.ts`); elsewhere a popover under the list's title, as the
  design's tablet popover. Either holds a `DropdownComponent` with the times every 15 minutes from
  00:00 to 23:45. On each `change` it refills the dropdown with the same times and its new value,
  as the date selector redraws itself after each write, and lists every `change` with its value. It
  also shows `navigator.language`, its `Intl.Locale`'s region, and the week's first day from
  `getWeekInfo()` or, failing that, `weekInfo`, or that neither exists.
  Add the three commands: "Make alert events" makes a calendar and two events 15 minutes ahead, as check
  4 writes them; "Read alert events" `GET`s both; "Move the dismissed alert" updates the second
  with `If-Match`, its start 10 minutes from now, its alarm's `ACKNOWLEDGED` and any snooze
  alarm related to it dropped.
- [ ] **Step 2 (maintainer):** Install the build on the Android emulator: make a copy with
  `scripts/pictures/demo-vault.mjs`, put it there with `scripts/pictures/push-vault.mjs`, as
  AGENTS.md's phone steps do, and remove
  the forward at the end. On the iPhone, open a test vault kept in iCloud Drive and copy the build
  into its `.obsidian/plugins/princelists/` from the Mac. Enter the test server's sign-in on each
  and run "Run calendar checks".
  Expected: on each device the plugin loads and its commands appear, then Task 2's rows, check
  13's hex the same as the desktop's.
- [ ] **Step 3 (maintainer):** On each phone and on an iPad, installed as on the iPhone, run "Try
  the date selector", then tap the dropdown and pick a time.
  Expected: the platform's own list or wheel shows; one pick fires one `change`, not one for each
  step the wheel turns; the modal or popover and the list stay open while the dropdown is refilled;
  no on-screen keyboard shows. Record what each platform does otherwise, how many `change` events
  one pick fires, and the language, region and first day shown. Run it on the Mac too, and on
  Windows and Linux where they are at hand, and record the language, region and first day there.
- [ ] **Step 4 (maintainer):** Set the iPhone's time zone by hand to one an hour behind the Mac's,
  so the events' wall-clock time is still ahead there. Run "Make alert events" on the Mac, check
  that both events show in the iPhone's Calendar app, then close Obsidian on the iPhone and wait.
  Expected: both alert at the wall-clock time written in the events, in the iPhone's zone, about
  75 minutes after they were made.
- [ ] **Step 5 (maintainer):** Snooze the first alert and dismiss the second in Apple's Calendar
  app, then run "Read alert events" on the Mac, which holds the events' IDs.
  Expected: each still has the alarm with the spike's `UID`, and `DTSTART` still floating. Record
  what Apple added: an `ACKNOWLEDGED`, a snooze alarm and its `RELATED-TO`.
- [ ] **Step 6 (maintainer):** Run "Move the dismissed alert" on the Mac, close Obsidian on the
  iPhone and wait. The command writes "10 minutes from now" by the Mac's wall clock, which floats.
  Expected: the moved event alerts again at its new time, about 70 minutes later by the iPhone's
  zone.

### Task 4: Redirects

Risk 1: whether `requestUrl` follows redirects, and whether it sends `Authorization` to another
host or over `http://`. Use a made-up credential, never the test password.

**Files:**
- Create: a small Node server outside the repository, with no dependencies, listening on two
  ports, A and B. Port A answers every request with a 302 to port B under a second name for the
  Mac, given on its command line; both log each request's method, host and whether it carried
  `Authorization`.
- Modify: `src/spike/checks.ts` (a "Try a redirect" command, sending `Authorization: Basic` and a
  made-up value to the settings' redirect start URL through `requestUrlFetch`, and recording the
  status and body it got)

- [ ] **Step 1:** Run the server on the Mac with `localhost` as port B's name. From desktop
  Obsidian, start at `http://127.0.0.1:<A>/`.
  Expected: a 302 in the report means `requestUrl` doesn't follow redirects; port B's reply means
  it does, and port B's log says whether `Authorization` came with it.
- [ ] **Step 2 (maintainer):** From the emulator, start at `http://10.0.2.2:<A>/` with the Mac's
  local network address as port B's name; from the iPhone, start at the Mac's local network address
  with the Mac's `.local` name as port B's.
  A phone that refuses plain `http://` (Android's cleartext rule, iOS's App Transport Security)
  records that refusal; it says nothing about `requestUrl` over `https://`.
- [ ] **Step 3:** For `https://` to `http://`, start each platform at
  `https://httpbin.org/redirect-to?url=http%3A%2F%2Fhttpbin.org%2Fheaders&status_code=302`, whose
  target echoes the request's headers.
  Expected: the echo shows whether `Authorization` came over `http://`. If the service doesn't
  answer, record "not checked" with the reason.

### Task 5: Other servers, outside writes and Unicode paths

Risks 3, 4 and 5, and the phones' catch-up event.

**Files:**
- Modify: `src/spike/checks.ts` (a "Watch the vault" command that turns the watcher on and off;
  a "List paths" command)

- [ ] **Step 1 (risk 4):** Run Nextcloud locally on the Mac from its official container image,
  make a test user and an app password, and run "Run calendar checks" from desktop with the
  server `http://localhost:<port>/`, the bare host, so discovery goes through `.well-known`.
  Record whether discovery worked. Repeat on Fastmail where a test account is at hand (maintainer);
  otherwise record "not checked".
  Expected: Task 2's rows 1 to 13.
- [ ] **Step 2 (risk 3, maintainer):** "Watch the vault" appends every metadata cache `changed`,
  vault `create`, `rename` and `delete`, and the page's `visibilitychange`, with the path and the
  time, to this device's report, and ignores every `Calendar checks` note. Turn it on, then change
  a list from outside Obsidian: on desktop from another program; on the iPhone, whose test vault
  is in iCloud Drive, from another device through iCloud Drive; through Syncthing where it's set
  up. Do the desktop one again after Obsidian has stayed open and idle for several hours. On
  each phone, put Obsidian in the background and bring it back.
  Expected: a `changed` for each outside change while Obsidian is open, and a
  `visibilitychange` to `visible` on each return. Record any that never came, with the platform
  and the sync tool.
- [ ] **Step 3 (risk 5, maintainer):** On macOS, make two lists by script: `Café.md` with its
  `é` composed (U+00E9) and `Crème.md` with its `è` decomposed (`e` and U+0300). Let them sync
  through Obsidian Sync, and through iCloud Drive or Syncthing where set up, then run "List paths"
  on every platform the vault syncs to (macOS, iOS, Android, Windows): it writes each list's path
  with the code points of its non-ASCII letters.
  Expected: each path reads the same on every platform. A path that differs between platforms is
  the result that sends the design back to the maintainer.

### Task 6: Record the results, and clean up

**Files:**
- Modify: `docs/superpowers/specs/2026-12-01-calendar-reminders-design.md`, "Risks to check before
  building"

- [ ] **Step 1:** Under each of the five risks, add a "**Checked (YYYY-MM-DD):**" line saying what
  was found, on which platforms and servers, with "not checked" and the reason for anything
  skipped, hosts only (Global Constraints). Add the measurements the calendar's plan needs: the
  replies of checks 11 and 12, the slowest request's duration, the hosts discovery named, and
  whether `requestUrl` follows redirects.
- [ ] **Step 2:** Apply the design's own rules for a failed risk, and only those: risk 1 failing
  for tsdav turns approach 2 ("Hand-written CalDAV") into the chosen one for CalDAV, keeping
  ical.js; risk 2 or 4 failing on floating time adds `calendar-timezone`; risk 4 failing on
  `MKCALENDAR` makes that server's sign-in offer only an existing calendar. A result the design
  sends back to the maintainer (`requestUrl` failing on a phone over `https://` in Tasks 2 and 3,
  the password sent across hosts or over `http://`, the alarm's `UID` dropped, risk 3 failing on a
  desktop, a path that differs between platforms) gets its "Checked" line and no other change:
  raise it in #321 and stop.
- [ ] **Step 3:** Run `node scripts/check-docs.mjs`.
  Expected: it passes.
- [ ] **Step 4:** Commit on a branch from `main` (not the spike's), "Record the calendar risk
  checks", and open the pull request as CONTRIBUTING.md says.
- [ ] **Step 5 (maintainer):** On each device, run a last spike command, "Delete spike
  calendars", which deletes only the calendars it recorded making. Then delete the spike branch,
  locally and on GitHub. Revoke
  the app-specific password; delete any calendar left from earlier tests by hand in the calendar
  app. Remove the spike build and its local-storage keys from each test vault, stop the Nextcloud
  container and the redirect server, and remove the emulator's forward. Check the account's own
  settings: no app-specific password for the checks is left.
