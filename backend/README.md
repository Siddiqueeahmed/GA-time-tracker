# GA Time Tracker — Backend API

Node.js + Express REST API for the GA Time Tracker application.
Uses a JSON-file store (no database required for development).

---

## Prerequisites

- Node.js v18+ (bundled at `../node-v24.14.1-win-x64/`)
- npm (use the bundled npm.cmd)

---

## Setup

```bash
# 1. Copy env template
cp .env.example .env
# 2. Edit .env — set JWT_SECRET (min 32 chars), EMAIL_*, SEED_* vars
# 3. Install dependencies
npm install
# 4. Seed initial users
npm run seed
# 5. Start the server
npm start
```

---

## Environment Variables

| Variable              | Required | Description                                           |
|-----------------------|----------|-------------------------------------------------------|
| `PORT`                | No       | HTTP port (default: 5000)                             |
| `NODE_ENV`            | No       | `development` or `production`                         |
| `JWT_SECRET`          | **Yes**  | Min 32 chars — use a 64-byte hex string               |
| `CORS_ORIGINS`        | No       | Comma-separated allowed origins                       |
| `EMAIL_USER`          | No       | Office 365 SMTP username                              |
| `EMAIL_PASS`          | No       | Office 365 SMTP password or App Password              |
| `SEED_ADMIN_USERNAME` | Seed     | Admin account username (used by `npm run seed`)       |
| `SEED_ADMIN_PASSWORD` | Seed     | Admin account password                                |
| `SEED_GA_USERNAME`    | Seed     | GA account username                                   |
| `SEED_GA_PASSWORD`    | Seed     | GA account password                                   |
| `LOG_LEVEL`           | No       | Pino log level: trace/debug/info/warn/error (default: info) |

---

## NPM Scripts

| Script          | Description                                           |
|-----------------|-------------------------------------------------------|
| `npm start`     | Start the production server                           |
| `npm run dev`   | Start with nodemon (auto-restart on change)           |
| `npm run seed`  | Create admin/GA users from SEED_* env vars            |
| `npm run migrate` | Migrate JSON data files to SQLite (one-time)        |
| `npm run backup`  | Copy app.db to backups/YYYY-MM-DD.db (keep 30)      |

---

## API Routes (v1)

All routes are prefixed `/api/v1`. The legacy `/api/*` prefix redirects with a `Deprecation: true` header.

### Auth
- `POST /api/v1/auth/login` — Login (rate-limited: 5/15min)
- `POST /api/v1/auth/register/request` — Request verification code (rate-limited: 3/hr)
- `POST /api/v1/auth/register/verify` — Verify code & create account

### Entries (requires Bearer token)
- `GET    /api/v1/entries` — List entries (supports `?from=&to=&limit=&offset=`)
- `POST   /api/v1/entries` — Create entry
- `PUT    /api/v1/entries/:id` — Update entry
- `DELETE /api/v1/entries/:id` — Soft-delete entry
- `GET    /api/v1/entries/export` — Download entries as CSV

### Admin (Supervisor role only)
- `GET /api/v1/admin/audit` — Paginated audit log

### Misc
- `GET /api/health` — Health check

---

## Data Files

JSON files are stored in `backend/data/`:
- `users.json`
- `entries.json`
- `verify_codes.json`
- `audit_logs.json`

---

## Deploy Notes

1. **Always set `NODE_ENV=production`** — disables devCode in registration responses.
2. **Use a strong `JWT_SECRET`** — minimum 32 chars, ideally a 64-byte hex string.
3. **SMTP for email** — configure `EMAIL_USER` + `EMAIL_PASS` with an App Password if using MFA.
4. **CORS** — set `CORS_ORIGINS` to your frontend domain(s) only.
5. **Reverse proxy** — run behind nginx/Caddy; do not expose port 5000 directly.
6. **Data backup** — run `npm run backup` via cron (daily recommended).
7. **Process manager** — use PM2 or systemd to keep the server running.
