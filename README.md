# GA Time Tracker

A full-stack time-tracking application for Graduate Assistants at TAMU-CC.
Built with **Node.js / Express** (backend) and **React + Vite** (frontend).

---

## Features

- Clock in / out with automatic time stamping
- Break tracking (lunch + extra breaks)
- Manual entry, edit, and soft-delete
- Monthly dashboard (FY 2025-26 fiscal year view)
- CSV export of all entries
- Email-verified account registration (6-digit code via Office 365 SMTP)
- Forgot-password / reset flow
- JWT access tokens (15 min) + httpOnly refresh cookies (30 days)
- CSRF double-submit protection
- Refresh-token reuse detection (full session revocation on theft)
- Audit log of all entry changes (Supervisor-only view)
- SQLite with WAL mode + online backup (rolling 15-min + daily 30-day snapshots)
- Structured JSON logging (pino)
- Sentry error monitoring (opt-in via env var)
- `/healthz` readiness endpoint (db, backup age, disk, smtp)
- pm2 + nginx production deployment

---

## Project structure

```
.
├── backend/            Express API
│   ├── routes/         auth, entries, admin
│   ├── middleware/     JWT auth, Zod validation
│   ├── lib/            calcHours, logger
│   ├── schemas/        Zod schemas
│   ├── scripts/        backup, restore, verify-backup, seed, cleanup-sessions, smtp-test
│   ├── tests/          vitest unit + supertest integration tests
│   ├── db.js           better-sqlite3 data layer
│   └── server.js       Express app entry point
├── my-app/             React + Vite frontend
│   └── src/
│       ├── api.js      fetch wrapper with auto-refresh
│       ├── GATimeTracker.jsx  main app shell
│       ├── LoginPage.jsx      login / register / forgot-password
│       └── ErrorBoundary.jsx  Sentry-integrated error screen
├── DEPLOY.md           Production deployment guide (nginx, pm2, cron, logrotate)
├── OPERATIONS.md       Operator runbook (restore, rotation, SMTP, pm2)
└── CHANGES.md          Full change history
```

---

## Quick start (development)

### Prerequisites
- Node.js 20+
- The portable `node-v24.14.1-win-x64/` folder (Windows only, not in repo) **or** a system Node installation

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env
# Edit .env — set JWT_SECRET (64-char hex), EMAIL_USER, EMAIL_PASS
npm run seed          # create admin + GA users
npm run dev           # nodemon on port 5001
```

Generate a JWT_SECRET:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 2. Frontend

```bash
cd my-app
npm install
npm run dev           # Vite dev server on port 5173 → proxies /api to :5001
```

Open `http://localhost:5173`.

---

## Environment variables

### backend/.env

| Variable | Required | Description |
|----------|----------|-------------|
| `JWT_SECRET` | ✅ | 64-char random hex — server exits if missing |
| `NODE_ENV` | — | `development` or `production` |
| `PORT` | — | Default `5001` |
| `CORS_ORIGINS` | prod | Comma-separated allowed origins |
| `EMAIL_USER` | — | Office 365 SMTP username |
| `EMAIL_PASS` | — | Office 365 app password |
| `SENTRY_DSN` | — | Sentry project DSN (blank = disabled) |
| `DB_FILE` | — | Override SQLite path (default `data/app.db`) |

### my-app/.env.production (frontend)

| Variable | Description |
|----------|-------------|
| `VITE_SENTRY_DSN` | Frontend Sentry DSN (blank = disabled) |
| `VITE_API_URL` | API base URL (leave blank when nginx serves same origin) |

---

## npm scripts

### Backend (`cd backend`)

| Script | Description |
|--------|-------------|
| `npm start` | Production start |
| `npm run dev` | nodemon dev server |
| `npm run seed` | Seed admin + GA users from env vars |
| `npm run backup` | Manual backup (rolling + daily) |
| `npm run restore` | Restore from a backup file |
| `npm run verify-backup` | Assert most-recent backup is fresh |
| `npm run cleanup` | Delete expired sessions |
| `npm run smtp-test` | Verify SMTP config |
| `npm test` | Run all tests (vitest) |

### Frontend (`cd my-app`)

| Script | Description |
|--------|-------------|
| `npm run dev` | Vite dev server |
| `npm run build` | Production build → `dist/` |

---

## Tests

```bash
cd backend
npm test
# 16 tests: 12 calcHours unit tests + 4 DST integration tests (supertest)
```

---

## Deployment

See [DEPLOY.md](DEPLOY.md) for the full nginx + pm2 + certbot + cron guide.
See [OPERATIONS.md](OPERATIONS.md) for the operator runbook.
