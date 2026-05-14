/**
 * Restore a SQLite backup over the live app.db.
 *
 * Usage:
 *   node scripts/restore.js <backup-filename>          # prompts for confirmation
 *   node scripts/restore.js <backup-filename> --yes    # skips prompt (CI/scripts)
 *
 * Examples:
 *   node scripts/restore.js backup-2026-05-07-1500.db
 *   node scripts/restore.js daily-2026-05-06.db --yes
 *
 * The backup file is looked up in backups/rolling/ then backups/daily/.
 * The live app.db is replaced only after the server is confirmed stopped
 * (the script warns but does not force-stop it).
 */

require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

const path     = require("path");
const fs       = require("fs");
const readline = require("readline");

const BACKUP_ROOT = path.join(__dirname, "../backups");
const DATA_DIR    = path.join(__dirname, "../data");
const DB_FILE     = process.env.DB_FILE || path.join(DATA_DIR, "app.db");

const [, , filename, flag] = process.argv;
const skipConfirm = flag === "--yes";

if (!filename) {
  console.error("Usage: node scripts/restore.js <backup-filename> [--yes]");
  console.error("Example: node scripts/restore.js backup-2026-05-07-1500.db");
  process.exit(1);
}

// Find the backup file in rolling or daily directories
const candidates = [
  path.join(BACKUP_ROOT, "rolling", filename),
  path.join(BACKUP_ROOT, "daily",   filename),
  path.join(BACKUP_ROOT, filename), // allow absolute-ish relative path
];

const src = candidates.find(p => fs.existsSync(p));
if (!src) {
  console.error(`ERROR: "${filename}" not found in backups/rolling/ or backups/daily/`);
  console.error("Available rolling backups:");
  try {
    fs.readdirSync(path.join(BACKUP_ROOT, "rolling")).slice(-5).forEach(f => console.error("  ", f));
  } catch { /* ignore */ }
  process.exit(1);
}

const stat = fs.statSync(src);
const ageMins = Math.round((Date.now() - stat.mtimeMs) / 60000);

console.log(`\nRestore plan:`);
console.log(`  Source : ${src}`);
console.log(`  Age    : ${ageMins} minutes`);
console.log(`  Target : ${DB_FILE}`);
console.log(`\nWARNING: Stop the server before restoring to avoid data corruption.`);
console.log(`WARNING: The current app.db will be renamed to app.db.pre-restore before replacement.\n`);

function doRestore() {
  const preRestore = DB_FILE + ".pre-restore";
  if (fs.existsSync(DB_FILE)) {
    fs.renameSync(DB_FILE, preRestore);
    console.log(`  Saved current DB → ${preRestore}`);
  }
  fs.copyFileSync(src, DB_FILE);
  console.log(`  Restored ${filename} → ${DB_FILE}`);
  console.log("\nRestore complete. Start the server to verify.");
  process.exit(0);
}

if (skipConfirm) {
  doRestore();
} else {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question('Type "yes" to confirm restore: ', answer => {
    rl.close();
    if (answer.trim().toLowerCase() === "yes") {
      doRestore();
    } else {
      console.log("Restore cancelled.");
      process.exit(0);
    }
  });
}
