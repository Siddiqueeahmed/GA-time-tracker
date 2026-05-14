/**
 * Admin routes — Supervisor role only.
 * GET /api/v1/admin/audit   — paginated audit log (hard-cap 200 per page)
 */

const express = require("express");
const auth    = require("../middleware/auth");
const db      = require("../db");

const router = express.Router();
router.use(auth);

function requireSupervisor(req, res, next) {
  if (req.role !== "Supervisor") {
    return res.status(403).json({ error: "Forbidden — Supervisor role required." });
  }
  next();
}

// GET /api/v1/admin/audit
router.get("/audit", requireSupervisor, (req, res) => {
  // idx_audit_timestamp index makes this fast without in-process sort
  const all   = db.raw.prepare("SELECT * FROM audit_logs ORDER BY timestamp DESC").all();
  const total = all.length;
  const limit = Math.min(parseInt(req.query.limit  || "100", 10), 200); // hard-cap 200
  const offset = parseInt(req.query.offset || "0", 10);
  const rows  = all.slice(offset, offset + limit);
  res.json({ rows, total });
});

module.exports = router;
