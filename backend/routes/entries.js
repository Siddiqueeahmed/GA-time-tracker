const express = require("express");
const { v4: uuidv4 } = require("uuid");
const db           = require("../db");
const auth         = require("../middleware/auth");
const calcHoursLib = require("../lib/calcHours");
const SEED_ENTRIES = require("../seed-entries");
const logger       = require("../lib/logger");
const validateBody = require("../middleware/validateBody");
const entrySchema  = require("../schemas/entry.schema");

const router = express.Router();
router.use(auth);

// Seed historical entries for siddique.ahmed on their first login
function seedIfEmpty(userId, username) {
  if (username !== "siddique.ahmed") return;
  if (db.entries.count(r => r.user_id === userId) > 0) return;

  for (const e of SEED_ENTRIES) {
    db.entries.insert({
      id:        e.id,
      user_id:   userId,
      date:      e.date,
      time_in:   e.timeIn,
      lunch_out: e.lunchOut,
      lunch_in:  e.lunchIn,
      time_out:  e.timeOut,
      breaks:    JSON.stringify(e.breaks),
      created_at: Date.now(),
      deleted_at: null,
    });
  }
}

function rowToEntry(r) {
  const entry = {
    id:       r.id,
    date:     r.date,
    timeIn:   r.time_in,
    lunchOut: r.lunch_out,
    lunchIn:  r.lunch_in,
    timeOut:  r.time_out,
    breaks:   JSON.parse(r.breaks || "[]"),
  };
  entry.hoursWorked = calcHoursLib(entry);
  return entry;
}

// ─── GET /api/v1/entries ──────────────────────────────────────────────────
// Supports: ?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=100&offset=0
router.get("/", (req, res) => {
  seedIfEmpty(req.userId, req.username);

  let rows = db.entries
    .filter(r => r.user_id === req.userId && !r.deleted_at)
    .sort((a, b) => a.date.localeCompare(b.date));

  // Date range filter
  const { from, to } = req.query;
  if (from) rows = rows.filter(r => r.date >= from);
  if (to)   rows = rows.filter(r => r.date <= to);

  const total  = rows.length;
  const limit  = Math.min(parseInt(req.query.limit  || "100", 10), 500);
  const offset = parseInt(req.query.offset || "0", 10);

  const page = rows.slice(offset, offset + limit);
  res.json({ rows: page.map(rowToEntry), total });
});

// ─── GET /api/v1/entries/export ───────────────────────────────────────────
router.get("/export", (req, res) => {
  const rows = db.entries
    .filter(r => r.user_id === req.userId && !r.deleted_at)
    .sort((a, b) => a.date.localeCompare(b.date));

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="time-entries.csv"`);

  res.write("date,timeIn,lunchOut,lunchIn,timeOut,hoursWorked\n");

  const CHUNK = 500;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const lines = rows.slice(i, i + CHUNK).map(r => {
      const e = rowToEntry(r);
      return [e.date, e.timeIn || "", e.lunchOut || "", e.lunchIn || "", e.timeOut || "", e.hoursWorked.toFixed(2)].join(",");
    });
    res.write(lines.join("\n") + (i + CHUNK < rows.length ? "\n" : ""));
  }

  res.end();
});

// ─── POST /api/v1/entries ─────────────────────────────────────────────────
router.post("/", validateBody(entrySchema), (req, res) => {
  const { date, timeIn, lunchOut, lunchIn, timeOut, breaks } = req.body || {};
  if (!date || !timeIn || !timeOut)
    return res.status(400).json({ error: "date, timeIn, and timeOut are required." });

  // timeOut must be after timeIn
  if (timeOut <= timeIn)
    return res.status(400).json({ error: "timeOut must be after timeIn." });

  // Reject entries longer than 16 hours
  const [inH, inM]   = timeIn.split(":").map(Number);
  const [outH, outM] = timeOut.split(":").map(Number);
  const diffMins = (outH * 60 + outM) - (inH * 60 + inM);
  if (diffMins > 16 * 60)
    return res.status(400).json({ error: "Entry cannot be longer than 16 hours." });

  const row = db.entries.insert({
    id:        uuidv4(),
    user_id:   req.userId,
    date,
    time_in:   timeIn,
    lunch_out: lunchOut || null,
    lunch_in:  lunchIn  || null,
    time_out:  timeOut,
    breaks:    JSON.stringify(breaks || []),
    created_at: Date.now(),
    deleted_at: null,
  });

  db.auditLogs.insert({
    id:            uuidv4(),
    actor_username: req.username,
    action:        "create",
    entity:        "entry",
    entity_id:     row.id,
    before_json:   null,
    after_json:    JSON.stringify(rowToEntry(row)),
    timestamp:     Date.now(),
  });

  res.status(201).json(rowToEntry(row));
});

// ─── PUT /api/v1/entries/:id ──────────────────────────────────────────────
router.put("/:id", validateBody(entrySchema), (req, res) => {
  const { date, timeIn, lunchOut, lunchIn, timeOut, breaks } = req.body || {};

  // Validate required fields
  if (!date || date.trim() === "")
    return res.status(400).json({ error: "date is required." });
  if (!timeIn || timeIn.trim() === "")
    return res.status(400).json({ error: "timeIn is required." });
  if (!timeOut || timeOut.trim() === "")
    return res.status(400).json({ error: "timeOut is required." });

  // timeOut must be after timeIn
  if (timeOut <= timeIn)
    return res.status(400).json({ error: "timeOut must be after timeIn." });

  // Reject entries longer than 16 hours
  const [inH, inM]   = timeIn.split(":").map(Number);
  const [outH, outM] = timeOut.split(":").map(Number);
  const diffMins = (outH * 60 + outM) - (inH * 60 + inM);
  if (diffMins > 16 * 60)
    return res.status(400).json({ error: "Entry cannot be longer than 16 hours." });

  // Capture before state for audit
  const before = db.entries.find(r => r.id === req.params.id && r.user_id === req.userId);
  if (!before) return res.status(404).json({ error: "Entry not found." });

  const changed = db.entries.update(
    r => r.id === req.params.id && r.user_id === req.userId,
    { date, time_in: timeIn, lunch_out: lunchOut || null,
      lunch_in: lunchIn || null, time_out: timeOut,
      breaks: JSON.stringify(breaks || []) }
  );

  if (!changed) return res.status(404).json({ error: "Entry not found." });

  const after = db.entries.find(r => r.id === req.params.id);

  db.auditLogs.insert({
    id:            uuidv4(),
    actor_username: req.username,
    action:        "update",
    entity:        "entry",
    entity_id:     req.params.id,
    before_json:   JSON.stringify(rowToEntry(before)),
    after_json:    JSON.stringify(rowToEntry(after)),
    timestamp:     Date.now(),
  });

  res.json({ success: true });
});

// ─── DELETE /api/v1/entries/:id — soft delete ─────────────────────────────
router.delete("/:id", (req, res) => {
  const before = db.entries.find(r => r.id === req.params.id && r.user_id === req.userId && !r.deleted_at);
  if (!before) return res.status(404).json({ error: "Entry not found." });

  // Write audit log and soft-delete atomically
  const auditId  = uuidv4();
  const now      = Date.now();
  const entryId  = req.params.id;

  db.transaction(() => {
    db.auditLogs.insert({
      id:             auditId,
      actor_username: req.username,
      action:         "delete",
      entity:         "entry",
      entity_id:      entryId,
      before_json:    JSON.stringify(rowToEntry(before)),
      after_json:     null,
      timestamp:      now,
    });
    db.entries.update(
      r => r.id === entryId && r.user_id === req.userId,
      { deleted_at: now }
    );
  });

  res.json({ success: true });
});

module.exports = router;
