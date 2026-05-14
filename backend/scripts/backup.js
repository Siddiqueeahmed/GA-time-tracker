/**
 * SQLite backup script — uses better-sqlite3's online backup API.
 *
 * Creates TWO types of backup on every run:
 *   backups/rolling/backup-YYYY-MM-DD-HHmm.db  — rolling 15-min snapshots, keep last 96
 *   backups/daily/daily-YYYY-MM-DD.db           — one per calendar day, keep last 30
 *
 * Cron (every 15 min):
 *   * /15 * * * *  cd /var/www/ga-timesheet/backend && node scripts/backup.js >> /var/log/ga-timesheet/backup.log 2>&1
 *
 * Run manually:  npm run backup
 */

require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

const path = require("path");
const fs   = require("fs");
const db   = require("../db");

const BACKUP_ROOT  = path.join(__dirname, "../backups");
const ROLLING_DIR  = path.join(BACKUP_ROOT, "rolling");
const DAILY_DIR    = path.join(BACKUP_ROOT, "daily");

const KEEP_ROLLING = 96;   // 96 × 15 min = 24 hours
const KEEP_DAILY   = 30;

fs.mkdirSync(ROLLING_DIR, { recursive: true });
fs.mkdirSync(DAILY_DIR,   { recursive: true });

function pad(n) { return String(n).padStart(2, "0"); }

function nowStamp() {
  const d = new Date();
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}`
  );
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function prune(dir, pattern, keep) {
  const entries = fs.readdirSync(dir)
    .filter(f => pattern.test(f))
    .sort(); // lexicographic = chronological for our naming scheme
  while (entries.length > keep) {
    const old = entries.shift();
    fs.unlinkSync(path.join(dir, old));
    console.log(`  pruned  ${old}`);
  }
}

async function run() {
  // ── Rolling backup ──────────────────────────────────────────────────────
  const rollingFile = path.join(ROLLING_DIR, `backup-${nowStamp()}.db`);
  await db.raw.backup(rollingFile);
  console.log(`[backup] rolling → ${path.basename(rollingFile)}`);
  prune(ROLLING_DIR, /^backup-\d{4}-\d{2}-\d{2}-\d{4}\.db$/, KEEP_ROLLING);

  // ── Daily snapshot (only if one doesn't exist yet for today) ───────────
  const dailyFile = path.join(DAILY_DIR, `daily-${todayStr()}.db`);
  if (!fs.existsSync(dailyFile)) {
    await db.raw.backup(dailyFile);
    console.log(`[backup] daily   → ${path.basename(dailyFile)}`);
    prune(DAILY_DIR, /^daily-\d{4}-\d{2}-\d{2}\.db$/, KEEP_DAILY);
  }

  db.raw.close();
  process.exit(0);
}

run().catch(err => {
  console.error("[backup] FAILED:", err.message);
  process.exit(1);
});
