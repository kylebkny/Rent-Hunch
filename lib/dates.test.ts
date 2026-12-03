import { test } from "node:test";
import assert from "node:assert/strict";
import { etDate, addDays, daysBetween } from "./dates";

test("04:00 UTC in winter is still the previous ET day (the old cron bug)", () => {
  assert.equal(etDate(new Date("2026-12-03T04:00:00Z")), "2026-12-02");
});

test("05:05 UTC is the new ET day in both EST and EDT", () => {
  assert.equal(etDate(new Date("2026-12-03T05:05:00Z")), "2026-12-03");
  assert.equal(etDate(new Date("2026-07-03T05:05:00Z")), "2026-07-03");
});

test("addDays crosses month and year boundaries", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

test("daysBetween", () => {
  assert.equal(daysBetween("2026-12-01", "2026-12-31"), 30);
  assert.equal(daysBetween("2026-12-31", "2026-12-01"), -30);
});
