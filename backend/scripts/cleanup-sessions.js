/**
 * Purge expired and old-revoked sessions from the database.
 *
 * Removes sessions where:
 *   - expires_at is in the past (expired, can never be used again), OR
 *   - revoked_at is set AND more than 7 days old (no longer needed for reuse detection)
 *
 * Run daily via cron:
 *   0 3 * * * cd /path/to/backend && node scripts/cleanup-sessions.js >> logs/cleanup.log 2>&1
 *
 * Or manually: npm run cleanup
 */

require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const db  = require("../db");

const now         = Date.now();
const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

const deleted = db.raw
  .prepare(`
    DELETE FROM sessions
    WHERE expires_at < ?
       OR (revoked_at IS NOT NULL AND revoked_at < ?)
  `)
  .run(now, now - sevenDaysMs);

console.log(`[cleanup-sessions] Removed ${deleted.changes} session(s).`);
process.exit(0);
