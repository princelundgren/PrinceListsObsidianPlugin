# Google Calendar sync implementation plan

Implements [2026-12-04-google-calendar-design.md](../specs/2026-12-04-google-calendar-design.md).
Each task lands in its own pull request against `main`, keeping diffs small and reviewable.

**Prerequisite before the post-Task-2 live-check checkpoint:** provision the dedicated Google Cloud
project, OAuth consent screen (External, Testing mode until verified), Web Application OAuth
client, Secret Manager secret value (`GOOGLE_CLIENT_SECRET`), and custom-domain DNS CNAME outside
this repository, and agree on the new network hosts in the tracking issue (`#321`).

---

### Task 1: Stateless OAuth proxy (`infra/proxy/`)

**Files:**
- Create: `infra/proxy/package.json`, `infra/proxy/src/server.ts`, `infra/proxy/src/server.test.ts`,
  `infra/proxy/Dockerfile`, `infra/proxy/tsconfig.json`
- Modify: `eslint.config.mts` to add `infra/` to `ignores` (`tsconfig.json` already includes only
  `src/**/*.ts`, `tests/**/*.ts`, and `vitest.config.ts`)
- Modify: `docs/superpowers/specs/2026-12-04-google-calendar-design.md` (`status: draft` ->
  `building`)

**Interfaces & behavior:**
- Zero runtime npm dependencies (`node:http`, `fetch`, `node:test`).
- `GET /oauth/google/callback`: requires `state` (`^[A-Za-z0-9_-]{32,128}$`) and **exactly one** of
  `code` (`^[A-Za-z0-9/_.-]{1,512}$`) or `error` (`^[a-z0-9_]{1,64}$`), returning `400` otherwise;
  ignores and drops any extra query parameters Google appends (`scope`, `authuser`, `prompt`, `hd`).
  Builds the `obsidian://princelists-google-auth` URI with `URLSearchParams`, HTML-escapes the URI
  in both `<meta http-equiv="refresh" content="0;url=...">` and the fallback `<a href>` link, and
  sends `Cache-Control: no-store`, `Referrer-Policy: no-referrer`,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and
  `Content-Security-Policy: default-src 'none'; style-src 'sha256-<hash>'; frame-ancestors 'none'`
  (matching the static inline `<style>` for the 44px touch target).
- `POST /oauth/google/token`: enforces `POST`, `Content-Type: application/json`, 4 KiB body cap,
  10-second upstream timeout, allowlisted `grant_type` (`authorization_code` requiring RFC 7636
  `code_verifier` `^[A-Za-z0-9._~-]{43,128}$` and exact `CALLBACK_URL` match, or `refresh_token`),
  per-instance IP rate limiting keyed on the right-most `X-Forwarded-For` entry added by Cloud Run,
  `Cache-Control: no-store`, and no `Access-Control-Allow-Origin`. Logs no headers, tokens, query
  strings, or bodies.
- `GET /healthz`: returns `200 OK`.

- [ ] **Step 1:** Add `infra/` to `ignores` in `eslint.config.mts`, set `status: building` in the
  design spec, and write unit tests in `infra/proxy/src/server.test.ts` covering allowlists, extra
  Google callback query parameters, XSS rejection, security headers, grant validation, body cap,
  timeout, and no-CORS behavior.
- [ ] **Step 2:** Implement `infra/proxy/src/server.ts` and `Dockerfile`.
- [ ] **Step 3:** Run `node --test` inside `infra/proxy/`, `node scripts/check-docs.mjs`,
  `npm run lint`, `npm run build`, and `npm test`.

---

### Task 2: Cloud Run OpenTofu and path-filtered CI/CD (`infra/tofu/`)

**Files:**
- Create: `infra/tofu/main.tf`, `infra/tofu/variables.tf`, `infra/tofu/outputs.tf`,
  `infra/tofu/versions.tf`, `.github/workflows/oauth-proxy.yml`

**Interfaces & behavior:**
- OpenTofu provisions:
  - Dedicated least-privilege Cloud Run service account with only
    `roles/secretmanager.secretAccessor` on the `GOOGLE_CLIENT_SECRET` resource.
  - Cloud Run v2 service (`min_instance_count = 0`, `max_instance_count = 3`, explicit concurrency,
    public invoker, plain `GOOGLE_CLIENT_ID` and `CALLBACK_URL`
    (`https://${var.custom_domain}/oauth/google/callback`) env vars, and `GOOGLE_CLIENT_SECRET`
    Secret Manager mount).
  - `google_logging_project_exclusion` on `_Default` excluding `run.googleapis.com/requests` for
    this Cloud Run service.
  - Secret Manager secret container and Cloud Run custom domain mapping.
- `.github/workflows/oauth-proxy.yml`: path-filtered (`paths: ['infra/**',
  '.github/workflows/oauth-proxy.yml']`), top-level `permissions: {}`, third-party actions pinned by
  full commit SHA, tests on PRs, and environment-gated deploy job with `id-token: write` scoped
  only to that job.

- [ ] **Step 1:** Add OpenTofu config in `infra/tofu/`.
- [ ] **Step 2:** Add `.github/workflows/oauth-proxy.yml`.
- [ ] **Step 3:** Run `tofu fmt -check`, `tofu validate`, `npm run lint`, `npm run build`, and
  `npm test`.

---

### Checkpoint (maintainer, before Tasks 3–6): Live risk checks

Once Tasks 1–2 merge and the proxy is deployed behind its custom domain, run the spec's **Risks to
check before building** (Risks 1–3: mobile `obsidian://` callback handoff, live
`calendar.app.created` + `calendar.calendarlist.readonly` API operations including `pl1<64 hex>`
IDs and `409` revival, and popup notification delivery) against a test Google account before
building the plugin code in Tasks 3–6.

---

### Task 3: Pure Google Calendar mappers (`src/core/google-calendar-map.ts`)

**Files:**
- Create: `src/core/google-calendar-map.ts`, `tests/core/google-calendar-map.test.ts`

**Interfaces & behavior:**
- Pure TypeScript with zero Obsidian imports:
  - `toGoogleEventId(plId)` / `fromGoogleEventId(googleId, extendedId?)`: bijective
    `pl1-<64 hex>` <-> `pl1<64 hex>` conversion.
  - `extractGoogleCalendarMarker(description)`: extracts strict `princelists-[0-9a-f]{16}` from
    calendar `description`.
  - `addMinutesToLocalDateTime(day, time, minutes)`: pure calendar-date arithmetic handling
    `23:50` -> next day `00:05` across month/year/leap-year boundaries.
  - `toGoogleEventBody(desired, timeZone)` and `mergeGoogleEvent(existing, desired, timeZone,
    options?)`: honors `forceDefaultHour`, preserves user `reminders.overrides` capped at Google's
    5-entry maximum (`{ method: 'popup', minutes: 0 }` plus up to 4 deduplicated user overrides),
    handles all-day `start.date` overrides and `status === 'cancelled'` revival, and reports
    `{ changed, body }`.
  - `toServerEventSummary(rawEvent)`: maps Google event JSON into `ServerEventSummary` (canonical
    `pl1-` ID, local `day`/`time`, and `reminders` -> `{ hasAlarm, triggerSeconds }`).

- [ ] **Step 1:** Write failing unit tests in `tests/core/google-calendar-map.test.ts`.
- [ ] **Step 2:** Implement `src/core/google-calendar-map.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.

---

### Task 4: `GoogleTokenManager` and PKCE OAuth handler (`src/obsidian/google-auth.ts`)

**Files:**
- Create: `src/obsidian/google-auth.ts`, `tests/obsidian/google-auth.test.ts`

**Interfaces & behavior:**
- `GoogleTokenManager`: plugin-owned in-memory `{ accessToken, expiresAt, refreshPromise }` cache
  with single-flight refresh deduplication, 60-second pre-expiry buffer, rotated `refresh_token`
  persistence to `app.secretStorage` (`princelists-google-refresh-token`), HTTP `401` or `400` with
  `invalid_grant` / `invalid_client` / `unauthorized_client` ->
  `CalendarRequestError('unauthorized', ...)`, and `clear()` on disconnect/`onunload()`.
- `GoogleAuthFlow`: generates 32-byte base64url `state` and PKCE `code_verifier`, stores pending
  attempt (10-minute expiry, atomic single-use consumption on callback match, cleared on error /
  `access_denied` / new start / unload), exchanges `code` via `POST /oauth/google/token`, and
  verifies `response.scope` includes both `calendar.app.created` and
  `calendar.calendarlist.readonly` before storing the refresh token.
- `revokeGoogleToken(refreshToken, fetchFn)`: POSTs `token=<refresh_token>` in
  `application/x-www-form-urlencoded` body to `https://oauth2.googleapis.com/revoke`.

- [ ] **Step 1:** Write unit tests in `tests/obsidian/google-auth.test.ts` covering PKCE challenge,
  single-use state consumption, concurrent refresh deduplication, `400`/`401` `invalid_grant` /
  `invalid_client`, rotated refresh tokens, and missing granular consent scope.
- [ ] **Step 2:** Implement `src/obsidian/google-auth.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.

---

### Task 5: `GoogleCalendarProvider` (`src/obsidian/google-calendar-client.ts`)

**Files:**
- Create: `src/obsidian/google-calendar-client.ts`, `tests/obsidian/google-calendar-client.test.ts`

**Interfaces & behavior:**
- Implements `CalendarProvider` over `createRequestUrlFetch` + `GoogleTokenManager` (parsing
  `calendarUrl` with `new URL()`, enforcing `origin === 'https://www.googleapis.com'`, empty
  `search`/`hash`, `^/calendar/v3/calendars/([A-Za-z0-9._~%-]+)$`, and valid decoded `calendarId`
  rejecting `.`, `..`, and `[/\\?#]` before attaching `Authorization: Bearer <accessToken>`):
  - `discover()`: ensures a valid access token.
  - `listPrinceListsCalendars()`: paginated `GET /users/me/calendarList`, filters to
    `accessRole === 'owner' && !primary`, extracts `princelists-[0-9a-f]{16}` from `description`.
  - `createCalendar(displayName)`: creates secondary calendar with IANA `timeZone` and
    `princelists-<16 hex>` marker in `description`.
  - `deleteCalendar(calendarUrl)`: `GET` verifies `princelists-[0-9a-f]{16}` marker before
    `DELETE`.
  - `calendarExists(calendarUrl)`: `GET /calendars/{encodedId}`.
  - `listEvents(calendarUrl)`: paginated `GET /events?singleEvents=false&showDeleted=false&timeZone=...`.
  - `createEvent`: `POST /events`; `409` delegates once to private
    `updateEventInternal(..., allowCreateFallback = false)`.
  - `updateEvent`: delegates to `updateEventInternal(..., allowCreateFallback = true)` (`GET` ->
    `404`/`410` checks `calendarExists` first, then falls back to `createEvent` when
    `allowCreateFallback` is true or throws `transient` when false; `status === 'cancelled'`
    revives via `PUT` (`status: 'confirmed'`); live merge with `If-Match: <etag>`, max 3 retries on
    `412`, skip `PUT` when unchanged).
  - `deleteEvent`: `DELETE /events/{googleId}`; `404`/`410` checks `calendarExists` first.
  - Error mapping: `401` (after 1 refresh retry) and `403 insufficientPermissions` -> `unauthorized`;
    `403 rateLimitExceeded`/`userRateLimitExceeded`, `429`, `503` -> `rate-limited`.

- [ ] **Step 1:** Write mock-fetch unit tests in `tests/obsidian/google-calendar-client.test.ts`
  covering `calendarUrl` origin and path-traversal validation (`..`, `%2e%2e`, `foo%2f..%2fbar`),
  discovery filtering, `409` revival vs live conflict vs `409` -> `GET` `404`/`410` `transient`
  error, `410` delete, `If-Match` retries, `403 insufficientPermissions`, and `deleteCalendar`
  marker guard.
- [ ] **Step 2:** Implement `src/obsidian/google-calendar-client.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.

---

### Task 6: Settings UI, draft provider state, and plugin wiring

**Files:**
- Modify: `src/obsidian/calendar-store.ts`, `src/obsidian/calendar-settings.ts`,
  `src/obsidian/calendar-sync.ts`, `src/view/calendar-modals.ts`, `src/main.ts`
- Modify: `tests/obsidian/calendar-settings.test.ts`, `tests/obsidian/calendar-sync.test.ts`

**Interfaces & behavior:**
- Add `'google'` to `CalendarProviderPreset` (`Google Calendar`) and `princelists-calendar-timezone`
  helpers (`app.loadLocalStorage` / `app.saveLocalStorage`) in `calendar-store.ts`.
- Keep draft `selectedProvider` in `CalendarSettingsState`, persisting `setCalendarProvider` only
  when **Save** or **Sign in with Google** succeeds so **Cancel** never corrupts an active
  connection. Saving a non-Google provider clears `GoogleTokenManager`,
  `princelists-google-refresh-token`, and `princelists-calendar-timezone`.
- Hide CalDAV fields and **Test**/**Save** when `selectedProvider === 'google'`; show **Cancel**
  and **Sign in with Google** (CTA).
- Wire plugin-owned `GoogleTokenManager` and `registerObsidianProtocolHandler('princelists-google-auth', ...)`
  in `src/main.ts`; complete sign-in even if Settings was closed.
- Disconnect: **Keep calendar** clears local Google tokens only; **Delete calendar** deletes the
  calendar first (keeping tokens on failure), then attempts a best-effort revoke via POST body to
  Google, always clears local state afterward (surfacing a notice if revocation failed), and warns
  in the modal that deleting the calendar disconnects all devices.
- Update CalDAV-only notices and descriptions to be provider-aware/neutral.

- [ ] **Step 1:** Add tests for draft provider cancel safety, Google Settings visibility, protocol
  handler completion, and Keep vs Delete disconnect semantics (including revoke failure after
  calendar deletion).
- [ ] **Step 2:** Implement the wiring across store, settings, sync engine, modals, and `main.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.

---

### Task 7: End-to-end live verification and documentation

**Files:**
- Modify: `README.md` (single-line paragraphs: Google Calendar feature, OAuth proxy and direct
  Google Calendar API disclosures, `calendar.app.created` + `calendar.calendarlist.readonly` scopes)
- Modify: `SECURITY.md` (OAuth proxy host, `googleapis.com`, `princelists-google-refresh-token` in
  shared `secretStorage`, Cloud Logging exclusion)
- Modify: `docs/superpowers/specs/2026-12-04-google-calendar-design.md` (`status: live`,
  `verified` date, and live verification results)

- [ ] **Step 1 (maintainer):** Verify end-to-end sign-in, sync, popup notifications, and Keep vs
  Delete disconnect in the plugin UI on macOS, iOS, and Android against the deployed Cloud Run proxy.
- [ ] **Step 2:** Update `README.md`, `SECURITY.md`, and the design spec, then run
  `node scripts/check-docs.mjs`, `npm run lint`, `npm run build`, and `npm test`.
