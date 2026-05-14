# GA Time Tracker — Operations Runbook

Reference for whoever is on-call or maintaining the server.

---

## Health checks

```bash
# Quick ping (always 200 when process is alive)
curl https://yourdomain.com/api/health

# Full readiness (db + backup age + disk + smtp)
curl https://yourdomain.com/healthz
# 200 → healthy; 503 → at least one check failed; body shows which
```

---

## Reading logs

Backend writes structured JSON (pino) in production, pretty-printed in dev.

```bash
# Live tail (pm2)
pm2 logs ga-timetracker

# Parse JSON logs with jq
tail -f /var/log/ga-timesheet/out.log | jq .

# Find all errors in the last 24 h
grep '"level":50' /var/log/ga-timesheet/out.log | jq '{time:.time, msg:.msg, err:.err}'

# Backup / verify logs
cat /var/log/ga-timesheet/backup.log
cat /var/log/ga-timesheet/verify.log
```

---

## Restore from backup

**Stop writes first.**

```bash
# List available backups
ls /opt/ga-timetracker/backups/rolling/   # last 96 (15-min intervals, 24 h)
ls /opt/ga-timetracker/backups/daily/     # last 30 days

# Dry run — shows what would happen
node scripts/restore.js backup-2026-05-07-1400.db

# Restore (adds --yes to skip confirmation prompt)
node scripts/restore.js backup-2026-05-07-1400.db --yes
# The current app.db is renamed to app.db.pre-restore before replacement.

# Restart after restore
pm2 restart ga-timetracker
```

---

## Add an admin / GA user

```bash
cd /opt/ga-timetracker
SEED_ADMIN_USERNAME=newadmin SEED_ADMIN_PASSWORD=<strong-password> \
SEED_GA_USERNAME=new.ga SEED_GA_PASSWORD=<strong-password> \
node scripts/seed-admin.js
```

To add a single user without touching the other, set only the relevant pair and leave
the other username/password variables unset (the script skips any pair that is blank).

---

## Rotate JWT_SECRET

Rotating the secret invalidates **all** active sessions immediately (all users will be
logged out).

1. Generate a new secret:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. Update `JWT_SECRET` in `/opt/ga-timetracker/.env`.
3. Reload the process:
   ```bash
   pm2 reload ga-timetracker
   ```

---

## Session expiry

Sessions expire automatically:

- **Access token**: 15 minutes (short, recovered via refresh cookie on next request).
- **Refresh token**: 30 days. Stored as bcrypt hash in the `sessions` table.
- **Cleanup cron** runs nightly at 03:00 and removes expired + old-revoked rows.

To manually nuke all sessions for one user (e.g. suspected account compromise):

```bash
node -e "
const db = require('./db');
const count = db.sessions.remove(s => s.user_id === '<user-id>');
console.log('Revoked', count, 'sessions');
"
```

Find the `user_id` from the users table:

```bash
node -e "
const db = require('./db');
const u = db.users.find(u => u.username === 'siddique.ahmed');
console.log(u?.id);
"
```

---

## SMTP not working

1. Run the smoke test:
   ```bash
   cd /opt/ga-timetracker && node scripts/smtp-smoke-test.js
   ```
2. Check `EMAIL_USER` and `EMAIL_PASS` are set in `.env`.
3. Confirm Office 365 app password is still valid (they expire if MFA policy changes).
4. The `/healthz` endpoint returns `"smtp": false` when the startup probe failed.
   SMTP failure does **not** crash the server — registration emails simply won't send.
   Users can still log in normally; only new-account verification and password-reset
   emails are affected.

---

## Disk full

The `/healthz` endpoint returns `"diskOk": false` when free space drops below 1 GB.

```bash
df -h /opt/ga-timetracker

# Prune old daily backups manually if needed
ls -lh /opt/ga-timetracker/backups/daily/ | head -20
rm /opt/ga-timetracker/backups/daily/backup-2026-01-*.db   # example

# Rolling backups self-prune at 96 files; daily at 30 files.
```

---

## Common errors

| Log message | Cause | Fix |
|---|---|---|
| `FATAL: JWT_SECRET is missing` | `.env` not loaded or key absent | Add `JWT_SECRET` to `.env` and restart |
| `SQLITE_BUSY` | Another process holding the DB write lock | `busy_timeout=5000` auto-retries; if persistent, check for zombie node processes |
| `SMTP verify failed` | Bad credentials or network | See SMTP section above |
| `ENOENT backups/rolling` | Backup dir not created yet | `mkdir -p backups/rolling backups/daily` and run `npm run backup` |
| 503 from `/healthz` `backupRecent: false` | No backup in last hour | Cron not running; check `crontab -l` and `/var/log/ga-timesheet/backup.log` |

---

## pm2 cheat sheet

```bash
pm2 status                    # process list
pm2 restart ga-timetracker    # hard restart (brief downtime)
pm2 reload ga-timetracker     # zero-downtime reload (fork mode)
pm2 stop ga-timetracker       # stop without removing
pm2 delete ga-timetracker     # remove from pm2 list
pm2 save                      # persist current process list across reboots
pm2 logs ga-timetracker --lines 200
```
