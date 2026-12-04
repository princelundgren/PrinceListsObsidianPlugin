# Google Calendar sync implementation plan

Implements [2026-12-04-google-calendar-design.md](../specs/2026-12-04-google-calendar-design.md).
Each task lands in its own pull request against `main`, keeping diffs small and reviewable.

**Prerequisite before Task 4–6 live checks:** provision the dedicated Google Cloud project, OAuth
consent screen (External, Testing mode until verified), Web Application OAuth client, Secret
Manager secret value, and custom-domain DNS CNAME outside this repository, and agree on the new
network hosts in the tracking issue (`#321`).

---

### Task 1: Stateless OAuth proxy (`infra/proxy/`)

**Files:**
- Create: `infra/proxy/package.json`, `infra/proxy/src/server.ts`, `infra/proxy/src/server.test.ts`,
  `infra/proxy/Dockerfile`, `infra/proxy/tsconfig.json`

**Interfaces & behavior:**
- Zero runtime npm dependencies (`node:http`, `fetch`, `node:test`).
- `GET /oauth/google/callback`: validates `state` (`^[A-Za-z0-9_-]{32,128}$`), `code`
  (`^[A-Za-z0-9/_.-]{1,512}$`), and `error` (`^[a-z0-9_]{1,64}$`), builds the
  `obsidian://princelists-google-auth` URI with `URLSearchParams`, HTML-escapes the fallback link,
  and sends `<meta http-equiv="refresh" content="0;url=...">` with `Cache-Control: no-store`,
  `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and
  `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`.
- `POST /oauth/google/token`: enforces `POST`, `Content-Type: application/json`, 4 KiB body cap,
  10-second upstream timeout, allowlisted `grant_type` (`authorization_code` requiring RFC 7636
  `code_verifier` `^[A-Za-z0-9._~-]{43,128}$` and exact `CALLBACK_URL` match, or `refresh_token`),
  per-instance IP rate limiting, `Cache-Control: no-store`, and no `Access-Control-Allow-Origin`.
  Logs no headers, tokens, query strings, or bodies.
- `GET /healthz`: returns `200 OK`.

- [ ] **Step 1:** Write unit tests in `infra/proxy/src/server.test.ts` covering allowlists, XSS
  rejection, security headers, grant validation, body cap, timeout, and no-CORS behavior.
- [ ] **Step 2:** Implement `infra/proxy/src/server.ts` and `Dockerfile`.
- [ ] **Step 3:** Run `node --test` inside `infra/proxy/` and `node scripts/check-docs.mjs`.

---

### Task 2: Cloud Run OpenTofu and path-filtered CI/CD (`infra/tofu/`)

**Files:**
- Create: `infra/tofu/main.tf`, `infra/tofu/variables.tf`, `infra/tofu/outputs.tf`,
  `infra/tofu/versions.tf`, `.github/workflows/oauth-proxy.yml`
- Modify: `tsconfig.json`, `eslint.config.mjs` (or `.eslintignore`) to exclude `infra/` from the
  plugin build and lint.

**Interfaces & behavior:**
- OpenTofu provisions:
  - Dedicated least-privilege Cloud Run service account with only
    `roles/secretmanager.secretAccessor` on the OAuth client secret resource.
  - Cloud Run v2 service (`min_instance_count = 0`, `max_instance_count = 3`, explicit concurrency,
    public invoker, Secret Manager env mounts).
  - `google_logging_project_exclusion` on `_Default` excluding `run.googleapis.com/requests` for
    this Cloud Run service.
  - Secret Manager secret container and Cloud Run custom domain mapping.
- `.github/workflows/oauth-proxy.yml`: path-filtered (`paths: ['infra/**']`), third-party actions
  pinned by full commit SHA, tests on PRs, and environment-gated deploy job with `id-token: write`
  scoped only to that job.

- [ ] **Step 1:** Add OpenTofu config and exclude `infra/` from plugin TypeScript/ESLint configs.
- [ ] **Step 2:** Add `.github/workflows/oauth-proxy.yml`.
- [ ] **Step 3:** Run `tofu fmt -check`, `tofu validate`, `npm run lint`, `npm run build`, and
  `npm test`.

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
    options?)`: honors `forceDefaultHour`, preserves user `reminders.overrides`, handles all-day
    `start.date` overrides and `status === 'cancelled'` revival, and reports `{ changed, body }`.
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
  persistence to `app.secretStorage` (`princelists-google-refresh-token`), `400 invalid_grant` /
  `invalid_client` / `unauthorized_client` -> `CalendarRequestError('unauthorized', ...)`, and
  `clear()` on disconnect/`onunload()`.
- `GoogleAuthFlow`: generates 32-byte base64url `state` and PKCE `code_verifier`, stores pending
  attempt (10-minute expiry, atomic single-use consumption on callback match, cleared on error /
  `access_denied` / new start / unload), exchanges `code` via `POST /oauth/google/token`, and
  verifies `response.scope` includes both `calendar.app.created` and
  `calendar.calendarlist.readonly` before storing the refresh token.
- `revokeGoogleToken(refreshToken, fetchFn)`: POSTs `token=<refresh_token>` in
  `application/x-www-form-urlencoded` body to `https://oauth2.googleapis.com/revoke`.

- [ ] **Step 1:** Write unit tests in `tests/obsidian/google-auth.test.ts` covering PKCE challenge,
  single-use state consumption, concurrent refresh deduplication, `400 invalid_grant`, rotated
  refresh tokens, and missing granular consent scope.
- [ ] **Step 2:** Implement `src/obsidian/google-auth.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.

---

### Task 5: `GoogleCalendarProvider` (`src/obsidian/google-calendar-client.ts`)

**Files:**
- Create: `src/obsidian/google-calendar-client.ts`, `tests/obsidian/google-calendar-client.test.ts`

**Interfaces & behavior:**
- Implements `CalendarProvider` over `createRequestUrlFetch` + `GoogleTokenManager`:
  - `discover()`: ensures a valid access token.
  - `listPrinceListsCalendars()`: paginated `GET /users/me/calendarList`, filters to
    `accessRole === 'owner' && !primary`, extracts `princelists-[0-9a-f]{16}` from `description`.
  - `createCalendar(displayName)`: creates secondary calendar with IANA `timeZone` and
    `princelists-<16 hex>` marker in `description`.
  - `deleteCalendar(calendarUrl)`: `GET` verifies `princelists-[0-9a-f]{16}` marker before
    `DELETE`.
  - `calendarExists(calendarUrl)`: `GET /calendars/{encodedId}`.
  - `listEvents(calendarUrl)`: paginated `GET /events?singleEvents=false&showDeleted=false&timeZone=...`.
  - `createEvent`: `POST /events`; `409` delegates once to `updateEvent(..., allowCreateFallback = false)`.
  - `updateEvent`: `GET` -> `404`/`410` checks `calendarExists` then creates; `status === 'cancelled'`
    revives via `PUT` (`status: 'confirmed'`); live merge with `If-Match: <etag>` (max 3 retries on
    `412`, skip `PUT` when unchanged).
  - `deleteEvent`: `DELETE /events/{googleId}`; `404`/`410` checks `calendarExists` first.
  - Error mapping: `401` (after 1 refresh retry) and `403 insufficientPermissions` -> `unauthorized`;
    `403 rateLimitExceeded`/`userRateLimitExceeded`, `429`, `503` -> `rate-limited`.

- [ ] **Step 1:** Write mock-fetch unit tests in `tests/obsidian/google-calendar-client.test.ts`
  covering discovery filtering, `409` revival vs live conflict, `410` delete, `If-Match` retries,
  `403 insufficientPermissions`, and `deleteCalendar` marker guard.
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
  helpers in `calendar-store.ts`.
- Keep draft `selectedProvider` in `CalendarSettingsState`, persisting `setCalendarProvider` only
  when **Save** or **Sign in with Google** succeeds so **Cancel** never corrupts an active
  connection.
- Hide CalDAV fields and **Test**/**Save** when `selectedProvider === 'google'`; show **Cancel**
  and **Sign in with Google** (CTA).
- Wire plugin-owned `GoogleTokenManager` and `registerObsidianProtocolHandler('princelists-google-auth', ...)`
  in `src/main.ts`; complete sign-in even if Settings was closed.
- Disconnect: **Keep calendar** clears local Google tokens only; **Delete calendar** deletes the
  calendar first (keeping tokens on failure), then revokes via POST body to Google and clears local
  state (modal warns it disconnects all devices).
- Update CalDAV-only notices and descriptions to be provider-aware/neutral.

- [ ] **Step 1:** Add tests for draft provider cancel safety, Google Settings visibility, protocol
  handler completion, and Keep vs Delete disconnect semantics.
- [ ] **Step 2:** Implement the wiring across store, settings, sync engine, modals, and `main.ts`.
- [ ] **Step 3:** Run `npm run lint`, `npm run build`, and `npm test`.

---

### Task 7: Live risk checks and documentation

**Files:**
- Modify: `README.md` (single-line paragraphs: Google Calendar feature, OAuth proxy and direct
  Google Calendar API disclosures, `calendar.app.created` + `calendar.calendarlist.readonly` scopes)
- Modify: `SECURITY.md` (OAuth proxy host, `googleapis.com`, `princelists-google-refresh-token` in
  shared `secretStorage`, Cloud Logging exclusion)
- Modify: `docs/superpowers/specs/2026-12-04-google-calendar-design.md` (`status: live`,
  `verified` date, and Risk 1–3 live results)

- [ ] **Step 1 (maintainer):** Run Risks 1–3 on macOS, iOS, and Android against the deployed Cloud
  Run proxy and a real Google account (Testing mode).
- [ ] **Step 2:** Update `README.md`, `SECURITY.md`, and the design spec, then run
  `node scripts/check-docs.mjs`, `npm run lint`, `npm run build`, and `npm test`.
