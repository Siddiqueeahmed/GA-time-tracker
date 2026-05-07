/**
 * Seed admin and GA users into the database.
 * Run manually: npm run seed
 *
 * Reads from environment variables:
 *   SEED_ADMIN_USERNAME, SEED_ADMIN_PASSWORD  — Supervisor account
 *   SEED_GA_USERNAME,    SEED_GA_PASSWORD     — Graduate Assistant account
 */

require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const bcrypt = require("bcryptjs");
const { v4: uuidv4 } = require("uuid");
const db = require("../db");

const {
  SEED_ADMIN_USERNAME,
  SEED_ADMIN_PASSWORD,
  SEED_GA_USERNAME,
  SEED_GA_PASSWORD,
} = process.env;

const PLACEHOLDERS = new Set([
  "", "your_password_here", "your_username_here", "change_me",
  "admin", "password", "secret",
]);

function validate(name, val) {
  if (!val || PLACEHOLDERS.has(val.trim().toLowerCase())) {
    console.error(`ERROR: ${name} is missing or still set to a placeholder value. Set a real value in .env.`);
    process.exit(1);
  }
}

validate("SEED_ADMIN_USERNAME", SEED_ADMIN_USERNAME);
validate("SEED_ADMIN_PASSWORD", SEED_ADMIN_PASSWORD);

function toDisplayName(username) {
  return username
    .split(".")
    .map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join(" ");
}

const seeds = [
  {
    username: SEED_ADMIN_USERNAME.trim().toLowerCase(),
    password: SEED_ADMIN_PASSWORD,
    role:     "Supervisor",
  },
];

if (SEED_GA_USERNAME && SEED_GA_PASSWORD) {
  seeds.push({
    username: SEED_GA_USERNAME.trim().toLowerCase(),
    password: SEED_GA_PASSWORD,
    role:     "Graduate Assistant",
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
