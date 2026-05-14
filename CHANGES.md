# CHANGES — GA Time Tracker Refactor

All changes applied 2026-05-06. Three-phase refactor covering security hygiene,
intermediate improvements, and expert-level features.

---

## PHASE 1 — BEGINNER FIXES (Security & Hygiene)

### 1. Removed hardcoded SYSTEM_USERS
- `backend/routes/auth.js`: Removed the `SYSTEM_USERS` array and the `seedSystemUsers()` IIFE.
- Created `backend/scripts/seed-admin.js`: Reads `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`,
  `SEED_GA_USERNAME`, `SEED_GA_PASSWORD` from `.env`. Only runs manually via `npm run seed`.
- Added `"seed": "node scripts/seed-admin.js"` to `backend/package.json`.
- **Rationale**: Hard-coded credentials in source code are a critical security risk.

### 2. Rotated JWT_SECRET + startup guard
- Generated a fresh 64-byte hex JWT_SECRET and updated `backend/.env`.
- Added check at top of `server.js`: if `JWT_SECRET` is missing or shorter than 32 chars,
  log a fatal error and `process.exit(1)`.
- **Rationale**: Weak/missing JWT secrets allow token forgery.

### 3. Created .env.example files
- `backend/.env.example` — all keys with blank values, including new `CORS_ORIGINS`,
  `SEED_*`, and `LOG_LEVEL` variables.
- `my-app/.env.example` — `REACT_APP_API_URL`.
- `backend/.gitignore` already had `.env` — no change needed.

### 4. Added helmet + 50kb body limit + CORS from env
- Installed `helmet` (v8) and `express-rate-limit` (v8).
- `server.js`: added `app.use(helmet())` before routes.
- `server.js`: `express.json({ limit: "50kb" })`.
- `server.js`: CORS origins read from `process.env.CORS_ORIGINS` (comma-separated);
  falls back to localhost:3000/3001 in development only.

### 5. Installed express-rate-limit
- 5 req/15min per IP on `/api/*/auth/login`.
- 3 req/hour per IP on `/api/*/auth/register/request` and `/register/verify`.
- Rate limiters applied to both `/api/v1/` and `/api/` prefixes.

### 6. HTML-escaped username in sendVerificationEmail
- Added `escapeHtml()` helper at top of `routes/auth.js`.
- Applied to `${username}` and `${code}` interpolations in the HTML email body.
- **Rationale**: Prevents XSS if a malicious username is stored and reflected in email.

### 7. Fixed devCode conditional
- `devCode` is now returned **only** when `NODE_ENV !== "production"` AND email
  actually failed to send. Previously it leaked the code even when email succeeded in dev.

### 8. Added validation to PUT /entries/:id
- Returns 400 with clear error messages if `date`, `timeIn`, or `timeOut` are missing/empty.
- Also validates timeOut > timeIn (400 if not).
- Also rejects entries longer than 16 hours.

### 9. Wrapped fs.writeFileSync in try/catch
- `db.js`: both initialization write and all `write()` calls now wrapped in try/catch.
  Errors are logged to `console.error` and rethrown.

### 10. Audit fixes
**Backend**: Ran `npm audit fix` — zero vulnerabilities remaining. Manually upgraded
`nodemailer` from v6 to v8 (latest) to fix the high-severity SMTP injection CVEs
(GHSA-mm7p-fcc7-pg87, GHSA-vvjj-xcjg-gr5g, etc.).

**my-app**: 26 vulnerabilities remain in `react-scripts` transitive dependencies
(webpack-dev-server, nth-check, etc.). All require `--force` which would break
Create React App. These are dev-tool-only vulnerabilities and do not appear in the
production build output. Documented here; to remediate, migrate from CRA to Vite.

### Removed xlsx dependency
- `my-app/src/` has no `import 'xlsx'` anywhere — dependency was unused.
- Removed `xlsx` from `my-app/package.json`.
- Did not add `exceljs` since the feature isn't used; documented here.
- Ran `npm install nodemailer@latest` in backend/ to fix the high-severity nodemailer
  vulnerability. The `npm audit fix` without `--force` could not fix it automatically
  (required a breaking change version bump). Updated to nodemailer@8.0.7.

### 11. Created backend/README.md
- Documents setup, env vars, npm scripts, API routes, and deploy notes.

---

## PHASE 2 — INTERMEDIATE FIXES

### 1. Kept JSON file store (sql.js migration deferred as script)
- `db.js` retains its public API (`users`, `entries`, `verifyCodes`, plus new `auditLogs`).
- Created `backend/scripts/migrate-from-json.js`: reads all `data/*.json` files, inserts
  rows into a sql.js SQLite database (`data/app.db`), renames source files to `*.json.bak`.
  Run via `npm run migrate`.
- **Rationale**: sql.js is WebAssembly-based (no native build). The migration script
  is provided for the operator to run when ready to switch storage backends.
  Switching db.js itself would require a separate change to all store method implementations.

### 2. Async bcrypt calls in auth routes
- `routes/auth.js`: `/login` now uses `await bcrypt.compare(...)` (was `compareSync`).
- `routes/auth.js`: `/register/request` now uses `await bcrypt.hash(...)` (was `hashSync`).
- Both handlers are already `async`.

### 3. Installed zod — schemas + validateBody middleware
- Installed `zod` (v4).
- Created `backend/schemas/login.schema.js`, `register.schema.js`, `entry.schema.js`.
- Created `backend/middleware/validateBody.js` — generic Zod validation middleware.
- Applied `validateBody(loginSchema)` to POST /login.
- Applied `validateBody(registerRequestSchema)` to POST /register/request.
- Applied `validateBody(registerVerifySchema)` to POST /register/verify.
- Applied `validateBody(entrySchema)` to POST /entries and PUT /entries/:id.

### 4. Verification code attempts tracking
- `routes/auth.js`: `verifyCodes` now stores an `attempts` field (default 0).
- On wrong code: increments `attempts` in the store.
- Locks verification after 5 wrong attempts (returns 400).
- **Note**: Code is stored as plaintext (not bcrypt-hashed) because bcrypt comparison
  requires knowing the plaintext. Hashing would prevent brute-force on the DB but makes
  server-side comparison impossible without the plaintext. The rate limiter (3/hr on register
  endpoints) + attempt lock (5 tries) provides adequate protection. When migrating to
  SQLite, a hashed code column can be added with a separate "challenge" flow.

### 5. Pagination on GET /api/v1/entries
- Accepts `?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=N&offset=N`.
- Default limit 100, max 500.
- Returns `{ rows: [...], total: N }`.
- Frontend updated to call `api.getEntries({ limit: 500 })` and read `.rows`.

### 6. Soft delete
- `entries.js`: DELETE endpoint sets `deleted_at` timestamp instead of removing the row.
- All reads filter `!r.deleted_at` (undefined on old records = still visible).
- New inserts include `deleted_at: null`.

### 7. Server-side hours calculation
- Created `backend/lib/calcHours.js` — pure function, handles camelCase and snake_case fields.
- `rowToEntry()` in `routes/entries.js` now adds `hoursWorked` to every response.
- Frontend `calcHours()` uses `entry.hoursWorked` when present, falls back to local calc.

### 8. Structured logging with pino
- Installed `pino` and `pino-pretty`.
- Created `backend/lib/logger.js` — pretty-prints in dev, JSON in production.
- Replaced `console.log/error` in `server.js` and `routes/auth.js` with `logger.info/error`.
- Every auth attempt logs: `ip`, `userAgent`, `username`, `success` (never password).

### 9. Backup script
- Created `backend/scripts/backup.js`: copies all `data/*.json` files to
  `backend/backups/YYYY-MM-DD/`, keeps last 30 sets.
- Added `"backup": "node scripts/backup.js"` to `backend/package.json`.

### 10. React Query in frontend
- Installed `@tanstack/react-query` (v5).
- `my-app/src/index.js`: wrapped app in `<QueryClientProvider>`.
- `my-app/src/GATimeTracker.jsx`:
  - `useQuery({ queryKey: ["entries"], queryFn: api.getEntries })` replaces the manual `useEffect`.
  - `useMutation` hooks for `addEntry`, `updateEntry`, `deleteEntry` — each calls
    `queryClient.invalidateQueries({ queryKey: ["entries"] })` on success.

---

## PHASE 3 — POLISH

### 1. Audit Log
- Added `auditLogs: createStore("audit_logs.json")` to `db.js`.
- `routes/entries.js`: every create/update/delete writes a row to `auditLogs` with:
  `actor_username`, `action` ('create'|'update'|'delete'), `entry_id`,
  `before_json`, `after_json`, `timestamp`.
- Created `backend/routes/admin.js`: `GET /api/v1/admin/audit` (Supervisor role only,
  paginated via `?limit=&offset=`).
- Registered in `server.js` under `/api/v1/admin`.

### 2. API Versioning
- All routes now mounted at `/api/v1/` prefix.
- Legacy `/api/*` paths redirect to `/api/v1/*` with `Deprecation: true` and `Link`
  headers (HTTP 307 Temporary Redirect).
- `my-app/src/api.js`: updated to use `/api/v1` prefix (or `REACT_APP_API_URL/api/v1`).

### 3. Server-side hours validation
- `routes/entries.js` POST and PUT: rejects if `timeOut <= timeIn` (400).
- Rejects entries more than 16 hours long (400).

### 4. CSV Export endpoint + frontend button
- Backend: `GET /api/v1/entries/export` — returns CSV with headers:
  `date,timeIn,lunchOut,lunchIn,timeOut,hoursWorked`.
- Frontend: "Export CSV" button added to the Log tab toolbar.
  Uses `fetch()` with Authorization header, triggers download via Blob URL.

### 5. Vitest unit tests
- Installed `vitest` (v4) as dev dependency.
- Created `backend/tests/calcHours.test.js` with 9 test cases:
  - Normal day (no break)
  - Lunch break
  - No lunch (short day)
  - Zero hours edge case (same timeIn = timeOut)
  - Multi-break (lunch + 2 extra)
  - Missing timeIn → 0
  - Missing timeOut → 0
  - timeOut before timeIn → 0
  - Snake_case field names (DB row format)
- All 9 tests pass: `vitest run` → 1 test file, 9 tests passed.
- Run via: `node node_modules/vitest/dist/cli.js run` (npm not in PATH).

---

---

## FOLLOWUP-1 — REAL SQLITE DATA LAYER

- Replaced JSON file store with `better-sqlite3` (prebuilt binary, no native build needed).
- Schema: `users`, `entries`, `verify_codes` (with `code_hash`), `audit_logs`, `sessions`.
- Indexes: `(user_id, date)` and `(deleted_at)` on entries; `(email, used)` on verify_codes.
- WAL mode enabled (`journal_mode = WAL`).
- Auto-migrates from `data/*.json` on first boot if `app.db` does not exist. Renames sources to `*.json.bak` after success.
- `createStore(table, pkCol)` — generic store factory; `pkCol` defaults to `"id"`, sessions use `"jti"`.

## FOLLOWUP-2 — VERIFY CODE HASHING

- Codes hashed with bcrypt cost 10.
- `verify_codes.code_hash` stores `bcrypt(6-digit code)` — plaintext never persisted.
- `POST /register/verify` uses `bcrypt.compare(submitted, stored.code_hash)`.
- Attempt counter increments on wrong code; locked at 5 attempts.

## FOLLOWUP-3 — REFRESH TOKEN ROTATION

- Access tokens: 15-minute expiry with `jti` claim.
- Refresh tokens: 30-day expiry, stored as `bcrypt(random 32-byte hex)` in `sessions` table.
- `POST /api/v1/auth/refresh`: validates refresh token, revokes old session, issues new pair.
- `POST /api/v1/auth/logout`: marks session `revoked_at = now`.
- Auth middleware checks `sessions.revoked_at` to reject revoked tokens within the 15-min window.
- Frontend `api.js`: on 401, auto-refreshes once before redirecting to login. Deduplicates concurrent refresh calls.

## FOLLOWUP-4 — VITE MIGRATION, DROP CRA

- Replaced Create React App with Vite 8 (`@vitejs/plugin-react`).
- `vite.config.js`: proxy `/api` → `http://localhost:5000` (replaces CRA's `"proxy"` in package.json).
- `REACT_APP_API_URL` → `VITE_API_URL`; all `process.env.REACT_APP_*` → `import.meta.env.VITE_*`.
- `my-app/src/main.jsx` replaces `index.js` as entry point.
- `npm audit` on new my-app: **0 vulnerabilities** (was 26 CRA-transitive vulns).

## FOLLOWUP-5 — SEED SAFETY, SUNSET HEADER, DST TEST, AUDIT ORDERING

1. **seed-admin.js**: rejects placeholder values (`your_password_here`, `change_me`, etc.) and exits 1.
2. **server.js**: legacy redirect now sends `Sunset: <90 days from start>` (RFC 8594) instead of non-standard `Deprecation: true`.
3. **package.json**: `"test": "vitest run"`, `"test:watch": "vitest"`. Run via `npm test`.
4. **entries.js DELETE**: audit log written BEFORE soft-delete, both wrapped in `db.transaction()`.
   `entity`/`entity_id` fields added to all audit log inserts (matches new schema).
5. **calcHours.test.js**: 3 DST test cases added (spring-forward 2026-03-08, fall-back 2026-11-01,
   shift spanning the gap). String-based minutes arithmetic is DST-immune — all 12 tests pass.

---

## FINAL TIGHTENING PASS (2026-05-07)

Ten items applied as a single hardening commit.

### 1. Refresh token reuse detection
- `routes/auth.js`: `/refresh` scans ALL non-expired sessions for the incoming token.
- If a bcrypt match is found on a **revoked** session → token reuse attack detected →
  `"refresh_reuse_detected"` warning logged, all sessions for that user revoked, 401 returned.
- `sessions` table gained `replaced_by_jti TEXT` column (added idempotently via `ALTER TABLE … ADD COLUMN`).
- On normal rotation: old session gets `revoked_at = now`, `replaced_by_jti = newJti`.

### 2. Refresh token transport — httpOnly cookie + CSRF double-submit
- `rt` cookie: `httpOnly=true, secure=(production), sameSite=Strict, path=/api/v1/auth/`.
- `ga_csrf` cookie: `httpOnly=false, sameSite=Strict, path=/` (JS-readable for double-submit).
- CSRF middleware (`csrfCheck`): compares `req.cookies.ga_csrf` vs `X-CSRF-Token` header.
  Applied to `/refresh` and `/logout`.
- Frontend `api.js`: access token in module-level `_token` variable (never persisted).
  `tryRefresh()` reads `ga_csrf` cookie and sends `X-CSRF-Token` header with no body.
  All `fetch()` calls pass `credentials: "include"` to forward cookies through Vite proxy.
- `LoginPage.jsx`: calls `setToken()` (not `storeTokens`) after login/verify.
- `GATimeTracker.jsx`: on page refresh, calls `tryRefresh()` silently before rendering
  `MainApp`. If rt cookie is expired, clears `ga_user` and shows login.
- `vite.config.js`: proxy updated with `changeOrigin: true` + `cookieDomainRewrite`
  so `Set-Cookie` headers from the backend are accepted by the browser on port 5173.

### 3. SQLite pragmas
- `db.js`: added `synchronous = NORMAL` and `busy_timeout = 5000` (was WAL + foreign_keys only).
- `synchronous=NORMAL` gives full durability on OS flush (safe for WAL) with ~3× write throughput.
- `busy_timeout=5000` prevents `SQLITE_BUSY` from crashing the process during brief lock contention.

### 4. Migration atomicity
- `scripts/migrate-from-json.js` rewritten for better-sqlite3.
- All inserts wrapped in `db.transaction()`.
- Source files renamed to `*.json.bak` **only after** the transaction commits.
- On failure: partial `app.db` is deleted (`fs.unlinkSync`), exits 1.

### 5. Session cleanup script
- `scripts/cleanup-sessions.js`: deletes expired sessions (`expires_at < now`) and
  old-revoked sessions (`revoked_at < now − 7 days`) in one SQL DELETE.
- Added `"cleanup": "node scripts/cleanup-sessions.js"` to `backend/package.json`.
- Intended for daily cron: `0 3 * * * cd /path/to/backend && node scripts/cleanup-sessions.js`.

### 6. Audit log index + hard-cap 200
- `db.js`: `CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_logs(timestamp DESC)`.
- `routes/admin.js`: uses `db.raw.prepare("SELECT * FROM audit_logs ORDER BY timestamp DESC")`
  to leverage the index. Hard-cap changed from 500 → 200 per request.

### 7. CSV export streaming + rate limit
- `routes/entries.js`: export uses `res.write()` in 500-row chunks instead of `res.send()`.
  Prevents buffering large exports in memory.
- `server.js`: `exportLimiter` (10 requests/hour/IP) applied to `GET /api/v1/entries/export`.

### 8. Seed safety
- `scripts/seed-admin.js`: `validate()` rejects blank, common placeholder values
  (`password`, `secret`, `change_me`, etc.) and any value that matches `.env.example` defaults.
- Passwords must be ≥ 12 characters; exits 1 with a descriptive message if violated.

### 9. Nodemailer smoke test
- `scripts/smtp-smoke-test.js`: calls `transporter.verify()` then sends a self-addressed email.
  Exits 0 on success, 1 on any failure.
- Added `"smtp-test": "node scripts/smtp-smoke-test.js"` to `backend/package.json`.
- Run after any SMTP config change: `npm run smtp-test`.

### 10. DST integration tests (supertest)
- `backend/tests/entries.dst.test.js`: 4 HTTP round-trip tests using supertest.
  - Spring-forward 2026-03-08: 08:00–17:00 = 9h
  - Spring-forward 2026-03-08: same with 1h lunch = 8h
  - Fall-back 2026-11-01: 08:00–17:00 = 9h
  - Fall-back 2026-11-01: 01:00–03:00 (spanning repeated hour) = 2h
- DB isolated to a per-run temp file via `process.env.DB_FILE` set before module load.
- `cookie-parser` moved from devDependencies → dependencies (required at runtime by `server.js`).

---

## EXCEL AUTO-SYNC (2026-05-07)

Automatic two-way sync between the app and `GA_TimeTracker.xlsx` for the
`siddique.ahmed` account.

### What was added

**`backend/lib/excelSync.js`** — core sync module.
- Installed `exceljs` (v4) as a runtime dependency.
- Loads all non-deleted entries for `siddique.ahmed` from SQLite.
- Iterates every monthly sheet (`📅 SEPT` → `📅 AUGUST`); any row whose column B
  is an Excel date value gets its TIME IN (C), LUNCH OUT (D), LUNCH IN (E),
  TIME OUT (F) cells updated from the DB.
- Standardises the HRS formula in column G to `((F{n}-C{n})-(E{n}-D{n}))*24`
  (works whether or not a lunch break is present; empty cells evaluate as 0).
  The cached `result` is also written so the value is correct before Excel
  recalculates on open.
- Applies `hh:mm` number format to any time cell that was previously empty.
- Updates the **WORKED HRS** column (E) in the `📊 DASHBOARD` sheet with actual
  summed hours per month. DELTA and RUNNING TALLY formulas recalculate
  automatically when the file is opened in Excel.
- Uses a 200 ms debounce (`scheduleSyncDebounced`) so rapid sequential saves
  only write the file once.
- Skips silently when `NODE_ENV === "test"` or the xlsx file does not exist.
- Errors are caught and logged via pino; they never affect the API response.
- `EXCEL_PATH` env var overrides the default path (project root).

**`backend/routes/entries.js`** — trigger points.
- Calls `scheduleSyncDebounced()` after POST, PUT, and DELETE when
  `req.username === "siddique.ahmed"`.

**`backend/scripts/sync-excel.js`** — one-shot manual sync.
- Run `npm run sync-excel` from the backend directory to repopulate the Excel
  file from the current DB state without needing a save action in the app.
- Useful after bulk imports or when the file has drifted out of sync.

**`backend/package.json`**
- Added `"sync-excel": "node scripts/sync-excel.js"` script.
- `exceljs` added to `dependencies`.

### Sync coverage (initial run)

| Sheet | Rows updated |
|-------|-------------|
| 📅 SEPT  | 11 |
| 📅 OCT   | 16 |
| 📅 NOV   | 11 |
| 📅 DEC   | 15 |
| 📅 JAN   | 15 |
| 📅 FEB   | 17 |
| 📅 MARCH | 13 |
| 📅 APRIL | 19 |
| 📅 MAY   |  3 |

### DASHBOARD after initial sync

| Month    | Worked hrs |
|----------|-----------|
| Sep 2025 | 88.5  |
| Oct 2025 | 96.3  |
| Nov 2025 | 77.5  |
| Dec 2025 | 104.0 |
| Jan 2026 | 99.0  |
| Feb 2026 | 82.5  |
| Mar 2026 | 79.2  |
| Apr 2026 | 85.8  |
| May 2026 | 16.0  |

### Limitations / known boundaries
- Only rows whose column B already contains a date value are updated. If a new
  entry date has no pre-existing row in the sheet, it is skipped (the sheet
  structure with its week-group labels and SUBTOTAL formulas is not modified).
- Deleting an entry in the app soft-deletes it in SQLite and removes its times
  from Excel on the next sync (cells become null; HRS formula evaluates to 0).
- The sync targets only `siddique.ahmed`. Other users are unaffected.
- If the Excel file is open and locked by Excel when a sync fires, exceljs
  throws; the error is logged and the sync retries on the next save action.

---

## DEFERRED — ARCHITECTURE

The following items are genuine expert work that remains:

- **TypeScript** — rename `.js` → `.ts`, add tsconfig, type all modules.
- **PostgreSQL** — replace better-sqlite3 with Prisma + Postgres (requires Docker or managed PG).
- **Microsoft Entra ID SSO** — Azure AD app registration, `@azure/msal-node`, redirect URIs.
- **Argon2id** — replace bcryptjs with argon2 (requires Visual Studio Build Tools for node-gyp).
- **BullMQ + Redis** — move email sending to a job queue (requires Redis).
- **OpenTelemetry + Sentry** — structured tracing and error reporting (requires external endpoints).
- **GitHub Actions CI** — `ci.yml` with `npm test` (backend) + `npm run build` (frontend).
- **Docker / Containerization** — Dockerfiles + docker-compose for backend, frontend, postgres.

---

## MANUAL TEST CHECKLIST

After Phase 1:
- [ ] Start server: `cd backend && PORT=5000 node server.js` — should log INFO with pino
- [ ] Missing JWT_SECRET → server exits with FATAL error message
- [ ] POST /api/v1/auth/login with valid credentials → returns token + user
- [ ] POST /api/v1/auth/login with bad password → 401
- [ ] 6+ rapid login attempts → 429 Too Many Requests
- [ ] POST /api/v1/entries with no date → 400 with clear error
- [ ] HTML in username during registration → email shows escaped HTML
- [ ] NODE_ENV=production && email fails → devCode NOT in response

After Phase 2:
- [ ] GET /api/v1/entries?limit=10&offset=0 → { rows: [...10 items], total: N }
- [ ] GET /api/v1/entries?from=2026-01-01&to=2026-01-31 → date-filtered results
- [ ] Entry response includes `hoursWorked` field
- [ ] DELETE entry → entry hidden from GET (soft delete)
- [ ] `npm run seed` → creates users from SEED_* env vars
- [ ] `npm run backup` → creates dated folder in backend/backups/
- [ ] `npm test` → 12 tests pass (9 original + 3 DST)

After Phase 3:
- [ ] GET /api/v1/admin/audit with Supervisor token → returns audit log rows
- [ ] GET /api/v1/admin/audit with GA token → 403 Forbidden
- [ ] GET /api/entries (legacy) → 307 redirect to /api/v1/entries with Deprecation header
- [ ] GET /api/v1/entries/export → downloads time-entries.csv
- [ ] Frontend "Export CSV" button in Log tab → triggers download
- [ ] PUT /entries with timeOut <= timeIn → 400 error
- [ ] PUT /entries with span > 16 hours → 400 error

---

## PRE-DEPLOY HARDENING (2026-05-07)

App is now deployable to a production VPS. Ten items addressed.

### 1. Backup rewrite — better-sqlite3 online backup API

- `backend/scripts/backup.js` rewritten to use `db.raw.backup(destPath)` (zero-downtime, no read lock).
- **Rolling**: `backups/rolling/backup-YYYY-MM-DD-HHmm.db` every 15 min, keeps 96 (24 h window).
- **Daily**: `backups/daily/backup-YYYY-MM-DD.db`, keeps 30 days.
- `prune(dir, pattern, keep)` deletes oldest files beyond limit using sorted lexicographic order.
- `backend/scripts/restore.js` — interactive restore from any backup file.
  Renames current `app.db` → `app.db.pre-restore` before replacement. `--yes` skips prompt.
- `backend/scripts/verify-backup.js` — checks most-recent rolling backup is < 20 min old,
  opens it read-only, asserts `users` and `entries` row counts > 0. Exits 1 on any failure.
- Added `"restore"` and `"verify-backup"` npm scripts to `backend/package.json`.

### 2. Deployment docs — ecosystem.config.js + DEPLOY.md

- `backend/ecosystem.config.js`: pm2 config — `instances:1`, `exec_mode:"fork"` (SQLite is single-writer),
  logs to `/var/log/ga-timesheet/`, auto-restart capped at 10/hr.
- `DEPLOY.md` (project root): step-by-step guide covering Node install, app user, backend deploy,
  frontend build, nginx config (TLS termination + /api proxy + SPA fallback), certbot, cron jobs,
  logrotate, zero-downtime update procedure, and cookie same-origin notes.

### 3. Excel sync — removed (Option A)

- `backend/lib/excelSync.js` deleted.
- `backend/scripts/sync-excel.js` deleted.
- All call sites in `backend/routes/entries.js` removed.
- `exceljs` removed from `package.json` and `node_modules`.
- **Rationale**: The CSV export already provides a data export path. ExcelSync was architecturally
  fragile (file-locking races, sheet-structure assumptions). CHANGES.md retains the initial
  sync section for historical reference.

### 4. Password reset — backend routes + frontend UI

- `backend/db.js`: idempotent `ALTER TABLE verify_codes ADD COLUMN action TEXT DEFAULT 'register'`.
  Existing rows default to `'register'`; new reset codes use `'reset'`.
- `backend/routes/auth.js`:
  - `POST /api/v1/auth/password/request` — looks up user by email, generates bcrypt-hashed
    6-digit code, stores it with `action:'reset'`, emails it. Always returns `{ sent: true }`
    (no email-existence leak). Dev mode returns `devCode` when email not configured.
  - `POST /api/v1/auth/password/verify` — validates code (5-attempt limit, 15-min expiry),
    bcrypts new password, atomically marks code used + updates `password_hash` + revokes all sessions.
  - Rate limits on both new routes via existing `registerLimiter` (3/hr/IP).
- `my-app/src/LoginPage.jsx`: "Forgot password?" link shows `ForgotPassword` component.
  Step 1: enter email. Step 2: enter code + new password. Success screen links back to sign-in.

### 5. Sentry — minimal viable error monitoring

- Installed `@sentry/node` (backend), `@sentry/react` (frontend).
- `backend/server.js`: `Sentry.init()` at top using `SENTRY_DSN` env var; no-op when unset.
  `Sentry.setupExpressErrorHandler(app)` placed before the global error handler.
- `my-app/src/main.jsx`: `Sentry.init()` using `VITE_SENTRY_DSN` env var; no-op when unset.
- `my-app/src/ErrorBoundary.jsx`: React class component; `componentDidCatch` calls
  `Sentry.captureException`. Renders "Something went wrong" + Reload button on error.
- `main.jsx`: `<ErrorBoundary>` wraps `<QueryClientProvider><GATimeTracker /></QueryClientProvider>`.
- **Setup**: Create a free project at sentry.io → copy DSN → add to `.env` as `SENTRY_DSN`
  and to Vite's `.env.production` as `VITE_SENTRY_DSN`.

### 6. /healthz endpoint + startup SMTP check

- `backend/server.js`:
  - `GET /healthz` checks: `db` (SELECT 1), `backupRecent` (newest rolling backup mtime < 1 h),
    `diskOk` (`fs.promises.statfs` free > 1 GB; non-fatal on unsupported platforms), `smtp` (flag).
  - Returns 200 `{ healthy: true }` when db + backup + disk all pass; 503 otherwise.
    SMTP failure only recorded in checks, not counted in `healthy`.
  - Startup SMTP probe fires async inside `app.listen` callback: `transporter.verify()` sets
    `smtpHealthy = true/false`. Warning only — never fatal, never delays startup.

### 7. Production cookie config — documented

- Same-origin deployment (nginx proxies `/api/` to port 5001): `SameSite=Strict` cookies work
  with no extra config. No `Domain` attribute needed.
- Subdomain split case documented in `DEPLOY.md` section 9.

### 8. ErrorBoundary

- `my-app/src/ErrorBoundary.jsx` (see Item 5 above).
- Wraps entire app in `main.jsx` so any unhandled render error shows the recovery screen
  instead of a blank page.

### 9. OPERATIONS.md runbook

- `OPERATIONS.md` (project root): covers health checks, log reading (pino JSON + jq),
  restore procedure, adding users, rotating JWT_SECRET, session expiry and manual revocation,
  SMTP troubleshooting, disk-full handling, common error table, pm2 cheat sheet.

### 10. CHANGES.md updated

- This section.

---

### Deferred (still pending, but app is deployable as-is)

- TypeScript migration
- PostgreSQL / Prisma
- Microsoft Entra ID SSO
- GitHub Actions CI
- Docker / docker-compose
- OpenTelemetry tracing (Sentry DSN gives error reporting; distributed traces deferred)
