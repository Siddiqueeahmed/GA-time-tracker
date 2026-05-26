/**
 * SQLite data layer — better-sqlite3.
 *
 * Public API per store: { all, find, filter, count, insert, update, remove }
 * plus db.transaction(fn) and db.raw (the underlying Database instance).
 */

const path   = require("path");
const fs     = require("fs");
const SQLite = require("better-sqlite3");

const DATA_DIR = path.join(__dirname, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, "app.db");
const sqlite  = new SQLite(DB_FILE);

// ── Pragmas ───────────────────────────────────────────────────────────────
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("synchronous = NORMAL");
sqlite.pragma("busy_timeout = 5000");
sqlite.pragma("foreign_keys = ON");

// ── Schema ────────────────────────────────────────────────────────────────

sqlite.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    username      TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name          TEXT,
    role          TEXT,
    initials      TEXT,
    email         TEXT,
    identifier    TEXT,
    created_at    INTEGER
  );

  CREATE TABLE IF NOT EXISTS entries (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    date       TEXT NOT NULL,
    time_in    TEXT,
    lunch_out  TEXT,
    lunch_in   TEXT,
    time_out   TEXT,
    breaks     TEXT DEFAULT '[]',
    deleted_at INTEGER,
    created_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_entries_user_date ON entries (user_id, date);
  CREATE INDEX IF NOT EXISTS idx_entries_deleted   ON entries (deleted_at);

  CREATE TABLE IF NOT EXISTS verify_codes (
    id            TEXT PRIMARY KEY,
    email         TEXT,
    code_hash     TEXT,
    username      TEXT,
    password_hash TEXT,
    name          TEXT,
    identifier    TEXT,
    expires_at    INTEGER,
    used          INTEGER DEFAULT 0,
    attempts      INTEGER DEFAULT 0,
    created_at    INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_verify_email_used ON verify_codes (email, used);

  CREATE TABLE IF NOT EXISTS audit_logs (
    id             TEXT PRIMARY KEY,
    actor_username TEXT,
    action         TEXT,
    entity         TEXT,
    entity_id      TEXT,
    before_json    TEXT,
    after_json     TEXT,
    timestamp      INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_logs (timestamp DESC);

  CREATE TABLE IF NOT EXISTS sessions (
    jti              TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL,
    refresh_hash     TEXT NOT NULL,
    expires_at       INTEGER NOT NULL,
    created_at       INTEGER NOT NULL,
    revoked_at       INTEGER,
    replaced_by_jti  TEXT
  );
`);

// Add columns that may be absent on databases created before this schema version
try { sqlite.exec("ALTER TABLE sessions ADD COLUMN replaced_by_jti TEXT"); }    catch { /* already exists */ }
try { sqlite.exec("ALTER TABLE verify_codes ADD COLUMN action TEXT DEFAULT 'register'"); } catch { /* already exists */ }
try { sqlite.exec("ALTER TABLE users ADD COLUMN can_manual_entry INTEGER DEFAULT 0"); }   catch { /* already exists */ }

// ── Generic store factory ─────────────────────────────────────────────────

function createStore(table, pkCol = "id") {
  return {
    all() {
      return sqlite.prepare(`SELECT * FROM ${table}`).all();
    },

    find(pred) {
      return sqlite.prepare(`SELECT * FROM ${table}`).all().find(pred) || null;
    },

    filter(pred) {
      return sqlite.prepare(`SELECT * FROM ${table}`).all().filter(pred);
    },

    count(pred) {
      if (!pred) return sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
      return sqlite.prepare(`SELECT * FROM ${table}`).all().filter(pred).length;
    },

    insert(item) {
      const cols = Object.keys(item);
      const ph   = cols.map(() => "?").join(", ");
      sqlite
        .prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${ph})`)
        .run(...cols.map(c => item[c] ?? null));
      return item;
    },

    update(pred, changes) {
      const rows    = sqlite.prepare(`SELECT * FROM ${table}`).all();
      const targets = rows.filter(pred);
      if (targets.length === 0) return 0;

      const setCols   = Object.keys(changes);
      const setClause = setCols.map(c => `${c} = ?`).join(", ");
      const stmt      = sqlite.prepare(
        `UPDATE ${table} SET ${setClause} WHERE ${pkCol} = ?`
      );

      let changed = 0;
      const doUpdates = sqlite.transaction(() => {
        for (const row of targets) {
          stmt.run(...setCols.map(c => changes[c] ?? null), row[pkCol]);
          changed++;
        }
      });
      doUpdates();
      return changed;
    },

    remove(pred) {
      const rows    = sqlite.prepare(`SELECT * FROM ${table}`).all();
      const targets = rows.filter(pred);
      if (targets.length === 0) return 0;

      const stmt = sqlite.prepare(`DELETE FROM ${table} WHERE ${pkCol} = ?`);
      const doDeletes = sqlite.transaction(() => {
        for (const row of targets) stmt.run(row[pkCol]);
      });
      doDeletes();
      return targets.length;
    },
  };
}

// ── Auto-migrate from JSON on first boot ──────────────────────────────────

const JSON_FILES = ["users.json", "entries.json", "verify_codes.json", "audit_logs.json"];

function jsonExists() {
  return JSON_FILES.some(f => fs.existsSync(path.join(DATA_DIR, f)));
}

function dbIsEmpty() {
  return sqlite.prepare("SELECT COUNT(*) AS n FROM users").get().n === 0;
}

if (dbIsEmpty() && jsonExists()) {
  console.log("[db] Migrating JSON → SQLite …");

  const TABLE_MAP = {
    "users.json":        { table: "users",
      cols: ["id","username","password_hash","name","role","initials","email","identifier","created_at"] },
    "entries.json":      { table: "entries",
      cols: ["id","user_id","date","time_in","lunch_out","lunch_in","time_out","breaks","created_at","deleted_at"] },
    "verify_codes.json": { table: "verify_codes",
      cols: ["id","email","username","password_hash","name","identifier","expires_at","used","attempts","created_at"] },
    "audit_logs.json":   { table: "audit_logs",
      cols: ["id","actor_username","action","before_json","after_json","timestamp"] },
  };

  const migrate = sqlite.transaction(() => {
    for (const file of JSON_FILES) {
      const filePath = path.join(DATA_DIR, file);
      if (!fs.existsSync(filePath)) continue;

      let rows;
      try { rows = JSON.parse(fs.readFileSync(filePath, "utf8")); }
      catch { console.error(`[db] Could not parse ${file}, skipping`); continue; }

      if (!Array.isArray(rows) || rows.length === 0) continue;

      const { table, cols } = TABLE_MAP[file];
      const ph   = cols.map(() => "?").join(", ");
      const stmt = sqlite.prepare(
        `INSERT OR IGNORE INTO ${table} (${cols.join(", ")}) VALUES (${ph})`
      );

      for (const row of rows) {
        if (file === "audit_logs.json") {
          stmt.run(row.id, row.actor_username, row.action,
                   row.before_json ?? null, row.after_json ?? null, row.timestamp);
        } else {
          stmt.run(...cols.map(c => row[c] ?? null));
        }
      }

      console.log(`[db]   ${table}: ${rows.length} rows migrated`);
    }
  });

  try {
    migrate();
    // Only rename to .bak after the transaction commits successfully
    for (const file of JSON_FILES) {
      const fp = path.join(DATA_DIR, file);
      if (fs.existsSync(fp)) {
        fs.renameSync(fp, fp + ".bak");
        console.log(`[db]   renamed ${file} → ${file}.bak`);
      }
    }
    console.log("[db] Migration complete.");
  } catch (err) {
    console.error("[db] Migration failed:", err.message);
  }
}

// ── Exports ───────────────────────────────────────────────────────────────

module.exports = {
  users:       createStore("users"),
  entries:     createStore("entries"),
  verifyCodes: createStore("verify_codes"),
  auditLogs:   createStore("audit_logs"),
  sessions:    createStore("sessions", "jti"),

  transaction: (fn) => sqlite.transaction(fn)(),
  raw: sqlite,
};
