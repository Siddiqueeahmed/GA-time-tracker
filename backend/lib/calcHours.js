/**
 * calcHours(entry) → float (hours worked)
 *
 * entry shape:
 *   { timeIn, timeOut, lunchOut?, lunchIn?, breaks?: [{start, end}] }
 *
 * All time values are "HH:MM" strings (24-hour).
 * Returns 0 for invalid / missing times.
 */

function timeToMins(t) {
  if (!t || typeof t !== "string") return null;
  const parts = t.split(":");
  if (parts.length < 2) return null;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
}

function calcHours(entry) {
  const inM  = timeToMins(entry.timeIn  || entry.time_in);
  const outM = timeToMins(entry.timeOut || entry.time_out);

  if (inM === null || outM === null) return 0;

  let total = outM - inM;
  if (total <= 0) return 0;

  // Subtract lunch break
  const loM = timeToMins(entry.lunchOut || entry.lunch_out);
  const liM = timeToMins(entry.lunchIn  || entry.lunch_in);
  if (loM !== null && liM !== null && liM > loM) {
    total -= (liM - loM);
  }

  // Subtract additional breaks
  const breaks = entry.breaks || [];
  if (Array.isArray(breaks)) {
    breaks.forEach(b => {
      const bs = timeToMins(b.start);
      const be = timeToMins(b.end);
      if (bs !== null && be !== null && be > bs) {
        total -= (be - bs);
      }
    });
  }

  return Math.max(0, total / 60);
}

module.exports = calcHours;
