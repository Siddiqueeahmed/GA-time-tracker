/**
 * Backup script — copies backend/data/*.json to backend/backups/YYYY-MM-DD/
 * Keeps last 30 backup sets. Run via: npm run backup
 *
 * Note: When migrated to SQLite (sql.js), this copies app.db instead.
 */

const fs   = require("fs");
const path = require("path");

const DATA_DIR   = path.join(__dirname, "../data");
const BACKUP_DIR = path.join(__dirname, "../backups");
const KEEP       = 30;

fs.mkdirSync(BACKUP_DIR, { recursive: true });

const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
const dest  = path.join(BACKUP_DIR, today);
fs.mkdirSync(dest, { recursive: true });

// Copy all data files
const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith(".json"));
if (files.length === 0) {
  console.log("No data files found to back up.");
  process.exit(0);
}

for (const f of files) {
  fs.copyFileSync(path.join(DATA_DIR, f), path.join(dest, f));
  console.log(`  Backed up ${f} → backups/${today}/${f}`);
}

// Prune old backups beyond KEEP
const sets = fs.readdirSync(BACKUP_DIR)
  .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
  .sort();

while (sets.length > KEEP) {
  const old = sets.shift();
  const oldPath = path.join(BACKUP_DIR, old);
  fs.rmSync(oldPath, { recursive: true, force: true });
  console.log(`  Pruned old backup: ${old}`);
}

console.log(`\nBackup complete: backups/${today}/ (${files.length} files)`);
process.exit(0);
