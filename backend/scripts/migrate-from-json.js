/**
 * Migration script: JSON file store → SQLite (better-sqlite3)
 *
 * Reads data/*.json, inserts all rows into data/app.db inside a single
 * transaction. Only renames source files to *.json.bak AFTER the
 * transaction commits successfully (atomic migration).
 *
 * Run via: npm run migrate
 * (Auto-runs on server startup when app.db is absent and *.json files exist.)
 */

require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

const fs     = require("fs");
const path   = require("path");
const SQLite = require("better-sqlite3");

const DATA_DIR = path.join(__dirname, "../data");
const DB_FILE  = process.env.DB_FILE || path.join(DATA_DIR, "app.db");

if (fs.existsSync(DB_FILE)) {
  console.log(`app.db already exists at ${DB_FILE} — nothing to do.`);
  process.exit(0);
}

const db = new SQLite(DB_FILE);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
    name TEXT, role TEXT, initials TEXT, email TEXT, identifier TEXT, created_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, date TEXT NOT NULL,
    time_in TEXT, lunch_out TEXT, lunch_in TEXT, time_out TEXT,
    breaks TEXT DEFAULT '[]', deleted_at INTEGER, created_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS verify_codes (
    id TEXT PRIMARY KEY, email TEXT, code_hash TEXT, username TEXT,
    password_hash TEXT, name TEXT, identifier TEXT,
    expires_at INTEGER, used INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0, created_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY, actor_username TEXT, action TEXT,
    entity TEXT, entity_id TEXT, before_json TEXT, after_json TEXT, timestamp INTEGER
  );
  CREATE TABLE IF NOT EXISTS sessions (
    jti TEXT PRIMARY KEY, user_id TEXT NOT NULL, refresh_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL,
    revoked_at INTEGER, replaced_by_jti TEXT
  );
`);

const TABLE_MAP = [
  { file: "users.json",        table: "users",
    cols: ["id","username","password_hash","name","role","initials","email","identifier","created_at"] },
  { file: "entries.json",      table: "entries",
    cols: ["id","user_id","date","time_in","lunch_out","lunch_in","time_out","breaks","created_at","deleted_at"] },
  { file: "verify_codes.json", table: "verify_codes",
    cols: ["id","email","username","password_hash","name","identifier","expires_at","used","attempts","created_at"] },
  { file: "audit_logs.json",   table: "audit_logs",
    cols: ["id","actor_username","action","before_json","after_json","timestamp"] },
];

const filesToBak = [];

// All inserts happen inside a single transaction
const migrate = db.transaction(() => {
  for (const { file, table, cols } of TABLE_MAP) {
    const filePath = path.join(DATA_DIR, file);
    if (!fs.existsSync(filePath)) { console.log(`  SKIP  ${file} — not found`); continue; }

    let rows;
    try { rows = JSON.parse(fs.readFileSync(filePath, "utf8")); }
    catch { console.error(`  ERROR reading ${file}`); continue; }

    if (!Array.isArray(rows) || rows.length === 0) { console.log(`  SKIP  ${file} — empty`); continue; }

    const ph   = cols.map(() => "?").join(", ");
    const stmt = db.prepare(`INSERT OR IGNORE INTO ${table} (${cols.join(", ")}) VALUES (${ph})`);

    let inserted = 0;
    for (const row of rows) {
      if (table === "audit_logs") {
        stmt.run(row.id, row.actor_username, row.action,
                 row.before_json ?? null, row.after_json ?? null, row.timestamp ?? null);
      } else {
        stmt.run(...cols.map(c => row[c] ?? null));
      }
      inserted++;
    }
    console.log(`  ${table}: ${inserted} / ${rows.length} rows`);
    filesToBak.push(filePath);
  }
});

try {
  console.log("Starting JSON → SQLite migration (atomic transaction)…\n");
  migrate();
  console.log(`\nDatabase saved to: ${DB_FILE}`);

  // Only rename to .bak after the transaction commits
  for (const fp of filesToBak) {
    fs.renameSync(fp, fp + ".bak");
    console.log(`  renamed ${path.basename(fp)} → ${path.basename(fp)}.bak`);
  }

  console.log("\nMigration complete.");
  db.close();
  process.exit(0);
} catch (err) {
  console.error("Migration failed:", err.message);
  db.close();
  try { fs.unlinkSync(DB_FILE); } catch { /* partial db removed */ }
  process.exit(1);
}
