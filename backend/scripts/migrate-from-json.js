/**
 * Migration script: JSON file store → SQLite (sql.js)
 *
 * Reads data/*.json, inserts all rows into SQLite, then renames
 * source files to *.json.bak to prevent re-migration.
 *
 * Run via: npm run migrate
 *
 * NOTE: This project currently uses the JSON file store (db.js).
 * To fully migrate, replace db.js with a sql.js-backed implementation.
 * This script demonstrates the data-migration step.
 */

require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

const fs   = require("fs");
const path = require("path");
const initSqlJs = require("sql.js");

const DATA_DIR = path.join(__dirname, "../data");
const DB_FILE  = path.join(DATA_DIR, "app.db");

async function migrate() {
  console.log("Starting JSON → SQLite migration...\n");

  const SQL = await initSqlJs();
  const db  = new SQL.Database();

  // Create tables
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT,
      role TEXT,
      initials TEXT,
      email TEXT,
      identifier TEXT,
      created_at INTEGER
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS entries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      date TEXT NOT NULL,
      time_in TEXT,
      lunch_out TEXT,
      lunch_in TEXT,
      time_out TEXT,
      breaks TEXT DEFAULT '[]',
      created_at INTEGER,
      deleted_at INTEGER
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS verify_codes (
      id TEXT PRIMARY KEY,
      email TEXT,
      code TEXT,
      username TEXT,
      password_hash TEXT,
      name TEXT,
      identifier TEXT,
      expires_at INTEGER,
      used INTEGER DEFAULT 0,
      attempts INTEGER DEFAULT 0,
      created_at INTEGER
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_username TEXT,
      action TEXT,
      entry_id TEXT,
      before_json TEXT,
      after_json TEXT,
      timestamp INTEGER
    );
  `);

  const tables = [
    { file: "users.json",        table: "users",       cols: ["id","username","password_hash","name","role","initials","email","identifier","created_at"] },
    { file: "entries.json",      table: "entries",     cols: ["id","user_id","date","time_in","lunch_out","lunch_in","time_out","breaks","created_at","deleted_at"] },
    { file: "verify_codes.json", table: "verify_codes",cols: ["id","email","code","username","password_hash","name","identifier","expires_at","used","attempts","created_at"] },
    { file: "audit_logs.json",   table: "audit_logs",  cols: ["id","actor_username","action","entry_id","before_json","after_json","timestamp"] },
  ];

  for (const { file, table, cols } of tables) {
    const filePath = path.join(DATA_DIR, file);
    if (!fs.existsSync(filePath)) {
      console.log(`  SKIP  ${file} — not found`);
      continue;
    }

    let rows;
    try {
      rows = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch {
      console.log(`  SKIP  ${file} — could not parse`);
      continue;
    }

    if (!Array.isArray(rows) || rows.length === 0) {
      console.log(`  SKIP  ${file} — empty`);
      continue;
    }

    let inserted = 0;
    for (const row of rows) {
      const placeholders = cols.map(() => "?").join(", ");
      const values       = cols.map(c => row[c] ?? null);
      try {
        db.run(`INSERT OR IGNORE INTO ${table} (${cols.join(", ")}) VALUES (${placeholders})`, values);
        inserted++;
      } catch (e) {
        console.error(`    ERROR inserting into ${table}:`, e.message);
      }
    }

    console.log(`  ${table}: inserted ${inserted} / ${rows.length} rows`);

    // Rename source file to .bak
    fs.renameSync(filePath, filePath + ".bak");
    console.log(`  Renamed ${file} → ${file}.bak`);
  }

  // Persist SQLite database to file
  const data = db.export();
  fs.writeFileSync(DB_FILE, Buffer.from(data));
  console.log(`\nDatabase saved to: ${DB_FILE}`);
  console.log("Migration complete.\n");

  db.close();
}

migrate().catch(err => {
  console.error("Migration failed:", err);
  process.exit(1);
});
