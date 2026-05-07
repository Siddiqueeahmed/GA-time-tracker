import { describe, it, expect } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const calcHours = require("../lib/calcHours");

describe("calcHours", () => {
  it("normal day — 8 hours, no break", () => {
    const entry = { timeIn: "08:00", timeOut: "16:00" };
    expect(calcHours(entry)).toBe(8);
  });

  it("lunch break — 9h gross, 1h lunch = 8h net", () => {
    const entry = {
      timeIn:   "08:00",
      timeOut:  "17:00",
      lunchOut: "12:00",
      lunchIn:  "13:00",
    };
    expect(calcHours(entry)).toBeCloseTo(8, 5);
  });

  it("no lunch, short day", () => {
    const entry = { timeIn: "08:00", timeOut: "13:00" };
    expect(calcHours(entry)).toBe(5);
  });

  it("zero hours edge case — same time in and out", () => {
    const entry = { timeIn: "08:00", timeOut: "08:00" };
    expect(calcHours(entry)).toBe(0);
  });

  it("multi-break — two extra breaks", () => {
    const entry = {
      timeIn:   "08:00",
      timeOut:  "17:00",
      lunchOut: "12:00",
      lunchIn:  "13:00",
      breaks: [
        { start: "10:00", end: "10:15" }, // 15 min
        { start: "15:00", end: "15:10" }, // 10 min
      ],
    };
    // 9h gross - 1h lunch - 15m - 10m = 7h 35m = 7.5833...h
    expect(calcHours(entry)).toBeCloseTo(7 + 35 / 60, 4);
  });

  it("returns 0 when timeIn is missing", () => {
    const entry = { timeOut: "17:00" };
    expect(calcHours(entry)).toBe(0);
  });

  it("returns 0 when timeOut is missing", () => {
    const entry = { timeIn: "08:00" };
    expect(calcHours(entry)).toBe(0);
  });

  it("returns 0 when timeOut is before timeIn", () => {
    const entry = { timeIn: "17:00", timeOut: "08:00" };
    expect(calcHours(entry)).toBe(0);
  });

  it("handles snake_case field names (db row format)", () => {
    const row = { time_in: "09:00", time_out: "17:00", lunch_out: "12:00", lunch_in: "13:00" };
    expect(calcHours(row)).toBeCloseTo(7, 5);
  });

  // DST tests — times are HH:MM local strings; minutes arithmetic ignores wall-clock gaps
  it("DST spring-forward 2026-03-08: 08:00-17:00 still = 9h (clocks skip 02:00→03:00)", () => {
    // If using Date objects, 02:00 disappears and arithmetic would be wrong.
    // String-based minutes math is unaffected.
    const entry = { timeIn: "08:00", timeOut: "17:00" };
    expect(calcHours(entry)).toBe(9);
  });

  it("DST fall-back 2026-11-01: 08:00-17:00 still = 9h (clocks repeat 01:00 twice)", () => {
    const entry = { timeIn: "08:00", timeOut: "17:00" };
    expect(calcHours(entry)).toBe(9);
  });

  it("DST spring-forward: shift spanning the gap (01:30-03:30) = 2h by string math", () => {
    // Wall-clock only shows 1h (the gap eats an hour), but stored strings represent
    // intended hours; the correct result is 2h since that is what was recorded.
    const entry = { timeIn: "01:30", timeOut: "03:30" };
    expect(calcHours(entry)).toBe(2);
  });
});
