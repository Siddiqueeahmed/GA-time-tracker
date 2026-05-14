/**
 * Verify the most recent SQLite backup is readable and non-empty.
 *
 * Checks:
 *   - Most recent rolling backup exists and is < 20 minutes old
 *   - Opens it with better-sqlite3 (read-only)
 *   - SELECT COUNT(*) FROM users  > 0
 *   - SELECT COUNT(*) FROM entries > 0
 *
 * Exits 0 on success, 1 on any failure.
 *
 * Schedule daily (or after each backup run):
 *   5 * /1 * * *  cd /var/www/ga-timesheet/backend && node scripts/verify-backup.js >> /var/log/ga-timesheet/backup-verify.log 2>&1
 */

require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

const path   = require("path");
const fs     = require("fs");
const SQLite = require("better-sqlite3");

const ROLLING_DIR  = path.join(__dirname, "../backups/rolling");
const MAX_AGE_MINS = 20; // alert if newest backup is older than this

function fail(msg) {
  console.error(`[verify-backup] FAIL: ${msg}`);
  process.exit(1);
}

// Find most recent rolling backup
let files;
try {
  files = fs.readdirSync(ROLLING_DIR)
    .filter(f => /^backup-\d{4}-\d{2}-\d{2}-\d{4}\.db$/.test(f))
    .sort();
} catch {
  fail(`Cannot read ${ROLLING_DIR} — has backup.js run yet?`);
}

if (files.length === 0) fail("No rolling backups found.");

const newest    = files[files.length - 1];
const newestPath = path.join(ROLLING_DIR, newest);
const stat       = fs.statSync(newestPath);
const ageMins    = (Date.now() - stat.mtimeMs) / 60000;

if (ageMins > MAX_AGE_MINS) {
  fail(`Newest backup "${newest}" is ${Math.round(ageMins)} minutes old (limit: ${MAX_AGE_MINS} min).`);
}

// Open read-only
let bak;
try {
  bak = new SQLite(newestPath, { readonly: true });
} catch (e) {
  fail(`Cannot open backup: ${e.message}`);
}

try {
  const userCount  = bak.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  const entryCount = bak.prepare("SELECT COUNT(*) AS n FROM entries").get().n;

  if (userCount === 0)  fail("users table is empty in backup.");
  if (entryCount === 0) fail("entries table is empty in backup.");

  console.log(`[verify-backup] OK — ${newest} (${Math.round(ageMins)}m old) — users: ${userCount}, entries: ${entryCount}`);
  process.exit(0);
} catch (e) {
  fail(`Query failed: ${e.message}`);
} finally {
  bak.close();
}
