/**
 * One-time setup script:
 *  1. Creates user siddique_ahmed with can_manual_entry = 0
 *  2. Grants can_manual_entry = 1 to siddique.ahmed and pairs.admin
 *  3. Clones all entries from siddique.ahmed → siddique_ahmed
 */
require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

const bcrypt = require("bcryptjs");
const { v4: uuidv4 } = require("uuid");
const db = require("../db");

// ── 1. Grant manual entry to existing privileged accounts ─────────────────
const privileged = ["siddique.ahmed", "pairs.admin"];
let granted = 0;
for (const uname of privileged) {
  const n = db.users.update(u => u.username === uname, { can_manual_entry: 1 });
  if (n) { console.log(`✓ can_manual_entry = 1  →  ${uname}`); granted++; }
  else   { console.warn(`  not found: ${uname}`); }
}

// ── 2. Create siddique_ahmed ───────────────────────────────────────────────
const existing = db.users.find(u => u.username === "siddique_ahmed");
let newUserId;

if (existing) {
  console.log("✓ siddique_ahmed already exists — skipping creation");
  newUserId = existing.id;
} else {
  const hash = bcrypt.hashSync("PAIRS@2025", 10);
  newUserId  = uuidv4();
  db.users.insert({
    id:               newUserId,
    username:         "siddique_ahmed",
    password_hash:    hash,
    name:             "Siddique Ahmed",
    role:             "Graduate Assistant",
    initials:         "SA",
    email:            null,
    identifier:       null,
    can_manual_entry: 0,
    created_at:       Date.now(),
  });
  console.log(`✓ created user  siddique_ahmed  (id: ${newUserId})`);
}

// ── 3. Clone entries from siddique.ahmed ──────────────────────────────────
const source = db.users.find(u => u.username === "siddique.ahmed");
if (!source) { console.error("siddique.ahmed not found — cannot clone entries"); process.exit(1); }

const existing_entries = db.entries.filter(e => e.user_id === newUserId);
if (existing_entries.length > 0) {
  console.log(`  siddique_ahmed already has ${existing_entries.length} entries — skipping clone`);
} else {
  const rows = db.entries.filter(e => e.user_id === source.id && !e.deleted_at);
  const clone = db.transaction(() => {
    for (const e of rows) {
      db.entries.insert({
        id:         uuidv4(),
        user_id:    newUserId,
        date:       e.date,
        time_in:    e.time_in,
        lunch_out:  e.lunch_out,
        lunch_in:   e.lunch_in,
        time_out:   e.time_out,
        breaks:     e.breaks,
        created_at: e.created_at,
        deleted_at: null,
      });
    }
    return rows.length;
  });
  console.log(`✓ cloned ${clone} entries  siddique.ahmed → siddique_ahmed`);
}

console.log("\nDone.");
process.exit(0);
