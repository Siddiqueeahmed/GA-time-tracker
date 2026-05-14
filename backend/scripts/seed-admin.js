/**
 * Seed admin and GA users into the database.
 * Run manually: npm run seed
 *
 * Reads from environment variables:
 *   SEED_ADMIN_USERNAME, SEED_ADMIN_PASSWORD  — Supervisor account
 *   SEED_GA_USERNAME,    SEED_GA_PASSWORD     — Graduate Assistant account
 */

require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

const fs     = require("fs");
const path   = require("path");
const bcrypt = require("bcryptjs");
const { v4: uuidv4 } = require("uuid");
const db = require("../db");

const {
  SEED_ADMIN_USERNAME,
  SEED_ADMIN_PASSWORD,
  SEED_GA_USERNAME,
  SEED_GA_PASSWORD,
} = process.env;

// Load .env.example values to compare against
const examplePath = path.join(__dirname, "../.env.example");
const exampleDefaults = new Set();
try {
  for (const line of fs.readFileSync(examplePath, "utf8").split("\n")) {
    const [, val] = line.split("=");
    if (val && val.trim()) exampleDefaults.add(val.trim().toLowerCase());
  }
} catch { /* .env.example missing — skip file comparison */ }

const PLACEHOLDERS = new Set([
  "", "your_password_here", "your_username_here", "change_me",
  "admin", "password", "secret",
]);

function validate(name, val, isPassword = false) {
  if (!val) {
    console.error(`ERROR: ${name} is not set. Set it in .env.`);
    process.exit(1);
  }
  const lower = val.trim().toLowerCase();
  if (PLACEHOLDERS.has(lower) || exampleDefaults.has(lower)) {
    console.error(`ERROR: ${name} is still set to a placeholder value. Use a real value.`);
    process.exit(1);
  }
  if (isPassword && val.length < 12) {
    console.error(`ERROR: ${name} must be at least 12 characters. Got ${val.length}.`);
    process.exit(1);
  }
}

validate("SEED_ADMIN_USERNAME", SEED_ADMIN_USERNAME);
validate("SEED_ADMIN_PASSWORD", SEED_ADMIN_PASSWORD, true);

function toDisplayName(username) {
  return username
    .split(".")
    .map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join(" ");
}

const seeds = [
  { username: SEED_ADMIN_USERNAME.trim().toLowerCase(), password: SEED_ADMIN_PASSWORD, role: "Supervisor" },
];

if (SEED_GA_USERNAME && SEED_GA_PASSWORD) {
  validate("SEED_GA_PASSWORD", SEED_GA_PASSWORD, true);
  seeds.push({
    username: SEED_GA_USERNAME.trim().toLowerCase(),
    password: SEED_GA_PASSWORD,
    role: "Graduate Assistant",
  });
}

let created = 0;
let skipped = 0;

for (const s of seeds) {
  const existing = db.users.find(r => r.username === s.username);
  if (existing) {
    console.log(`  SKIP  ${s.username} — already exists`);
    skipped++;
    continue;
  }
  const initials = s.username.slice(0, 2).toUpperCase();
  db.users.insert({
    id:            uuidv4(),
    username:      s.username,
    password_hash: bcrypt.hashSync(s.password, 10),
    name:          toDisplayName(s.username),
    role:          s.role,
    initials,
    email:         null,
    identifier:    null,
    created_at:    Date.now(),
  });
  console.log(`  CREATE ${s.username} (${s.role})`);
  created++;
}

console.log(`\nDone. Created: ${created}, Skipped: ${skipped}`);
process.exit(0);
