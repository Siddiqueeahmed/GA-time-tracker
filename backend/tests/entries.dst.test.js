/**
 * Integration tests: DST boundary dates via the HTTP API.
 *
 * Verifies that hoursWorked is computed correctly for entries on US DST
 * transition days (spring-forward and fall-back). calcHours() is string-based
 * so DST cannot affect it, but this test confirms the API round-trip
 * (POST → GET) preserves the correct value end-to-end.
 *
 * DB isolation: each test file gets its own in-memory SQLite instance via
 * the DB_FILE env var, which is set before the db/server modules are loaded.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createRequire } from "module";
import os from "os";
import path from "path";
import fs from "fs";

// ── Isolate DB to a temp file so this test never touches app.db ─────────────
const tmpDb = path.join(os.tmpdir(), `ga_dst_test_${process.pid}.db`);
process.env.DB_FILE    = tmpDb;
process.env.JWT_SECRET = "dst-integration-test-secret-at-least-32-chars-long";
process.env.NODE_ENV   = "test";

// Load modules AFTER env vars are set (require evaluates lazily here)
const require = createRequire(import.meta.url);
const request  = require("supertest");
const bcrypt   = require("bcryptjs");
const { v4: uuidv4 } = require("uuid");
const app = require("../server");
const db  = require("../db");

// ── Seed a test user once ────────────────────────────────────────────────────

let authHeader;

beforeAll(async () => {
  const id   = uuidv4();
  const hash = await bcrypt.hash("TestPassword123!", 10);
  db.users.insert({
    id,
    username:      "dst.tester",
    password_hash: hash,
    name:          "DST Tester",
    role:          "Graduate Assistant",
    initials:      "DT",
    email:         null,
    identifier:    null,
    created_at:    Date.now(),
  });

  const loginRes = await request(app)
    .post("/api/v1/auth/login")
    .send({ username: "dst.tester", password: "TestPassword123!" });

  expect(loginRes.status).toBe(200);
  authHeader = `Bearer ${loginRes.body.token}`;
});

afterAll(() => {
  try { fs.unlinkSync(tmpDb); }           catch { /* ignore */ }
  try { fs.unlinkSync(tmpDb + "-wal"); }  catch { /* ignore */ }
  try { fs.unlinkSync(tmpDb + "-shm"); }  catch { /* ignore */ }
});

// ── Helpers ──────────────────────────────────────────────────────────────────

async function postEntry(entry) {
  const res = await request(app)
    .post("/api/v1/entries")
    .set("Authorization", authHeader)
    .send(entry);
  expect(res.status).toBe(201);
  return res.body;
}

async function getEntry(id) {
  const res = await request(app)
    .get("/api/v1/entries")
    .set("Authorization", authHeader);
  expect(res.status).toBe(200);
  return res.body.rows.find(r => r.id === id);
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("DST boundary entries (API round-trip)", () => {
  it("spring-forward 2026-03-08: 08:00–17:00 = 9h (no break)", async () => {
    const created = await postEntry({
      date:    "2026-03-08",
      timeIn:  "08:00",
      timeOut: "17:00",
    });
    const entry = await getEntry(created.id);
    expect(entry.hoursWorked).toBeCloseTo(9, 5);
  });

  it("spring-forward 2026-03-08: 08:00–17:00 with 1h lunch = 8h net", async () => {
    const created = await postEntry({
      date:     "2026-03-08",
      timeIn:   "08:00",
      timeOut:  "17:00",
      lunchOut: "12:00",
      lunchIn:  "13:00",
    });
    const entry = await getEntry(created.id);
    expect(entry.hoursWorked).toBeCloseTo(8, 5);
  });

  it("fall-back 2026-11-01: 08:00–17:00 = 9h (no break)", async () => {
    const created = await postEntry({
      date:    "2026-11-01",
      timeIn:  "08:00",
      timeOut: "17:00",
    });
    const entry = await getEntry(created.id);
    expect(entry.hoursWorked).toBeCloseTo(9, 5);
  });

  it("fall-back 2026-11-01: shift spanning repeated hour (01:00–03:00) = 2h", async () => {
    // On fall-back night the clock goes 01:59 → 01:00 again.
    // calcHours uses string arithmetic so it yields 02:00 = 2h regardless of wall clock.
    const created = await postEntry({
      date:    "2026-11-01",
      timeIn:  "01:00",
      timeOut: "03:00",
    });
    const entry = await getEntry(created.id);
    expect(entry.hoursWorked).toBeCloseTo(2, 5);
  });
});
