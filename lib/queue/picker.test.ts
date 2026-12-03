import { test } from "node:test";
import assert from "node:assert/strict";
import { planQueue, pickForDate, daysQueued, mixBucket, type Candidate } from "./picker";
import { addDays } from "../dates";

let seq = 0;
function cand(neighborhood: string, extra: Partial<Candidate> = {}): Candidate {
  seq++;
  return {
    id: `c${String(seq).padStart(4, "0")}`,
    neighborhood,
    beds: seq % 4,
    actual_rent: 2000 + (seq % 5) * 800,
    building_key: `${seq} main st`,
    created_at: `2026-01-01T00:00:${String(seq % 60).padStart(2, "0")}Z`,
    ...extra,
  };
}

const dates = (start: string, n: number) => Array.from({ length: n }, (_, i) => addDays(start, i));

test("a 30-day plan follows the borough mix when supply allows", () => {
  const pool: Candidate[] = [];
  for (const h of ["Bushwick", "Bed-Stuy", "Flatbush", "Chelsea", "Harlem", "Astoria", "Jamaica", "Mott Haven", "Port Morris", "St. George"]) {
    for (let i = 0; i < 20; i++) pool.push(cand(h));
  }
  const plan = planQueue(dates("2026-12-04", 30), pool, []);
  assert.equal(plan.length, 30);
  const count = (b: string) => plan.filter((p) => mixBucket(p.listing.neighborhood) === b).length;
  const near = (b: string, target: number) =>
    assert.ok(Math.abs(count(b) - target) <= 1, `${b}: ${count(b)} vs ~${target}`);
  near("Brooklyn", 10.5);
  near("Manhattan", 6);
  near("Queens", 6);
  near("Bronx", 6);
  near("Staten Island", 1.5);
  // No neighborhood hogs its borough: Brooklyn's ~10 days spread over 3 hoods.
  const bk = plan.filter((p) => mixBucket(p.listing.neighborhood) === "Brooklyn").map((p) => p.listing.neighborhood);
  for (const h of ["Bushwick", "Bed-Stuy", "Flatbush"]) {
    assert.ok(bk.filter((x) => x === h).length >= 2, `${h} under-used: ${bk.join(",")}`);
  }
});

test("a borough with no supply cedes its days", () => {
  const pool: Candidate[] = [];
  for (const h of ["Bushwick", "Astoria"]) for (let i = 0; i < 20; i++) pool.push(cand(h));
  const plan = planQueue(dates("2026-12-04", 20), pool, []);
  assert.equal(plan.length, 20);
});

test("no back-to-back neighborhood when there's a choice", () => {
  const pool: Candidate[] = [];
  for (const h of ["Bushwick", "Flatbush", "Crown Heights"]) for (let i = 0; i < 10; i++) pool.push(cand(h));
  const plan = planQueue(dates("2026-12-04", 15), pool, []);
  for (let i = 1; i < plan.length; i++) {
    assert.notEqual(plan[i].listing.neighborhood, plan[i - 1].listing.neighborhood);
  }
});

test("never repeats a building within 30 days", () => {
  const pool = [
    cand("Bushwick", { building_key: "1 same st" }),
    cand("Bushwick", { building_key: "1 same st" }),
    cand("Bushwick", { building_key: "2 other st" }),
  ];
  const plan = planQueue(dates("2026-12-04", 3), pool, []);
  const keys = plan.map((p) => p.listing.building_key);
  assert.deepEqual(keys.sort(), ["1 same st", "2 other st"]);
});

test("a building used recently (already live) is blocked until the cooldown ends", () => {
  const c = cand("Bushwick", { building_key: "9 cool st" });
  const placed = [{ date: "2026-12-01", neighborhood: "Bushwick", beds: 1, actual_rent: 3000, building_key: "9 cool st" }];
  assert.equal(pickForDate("2026-12-20", [c], placed), null);
  assert.equal(pickForDate("2026-12-31", [c], placed)?.id, c.id);
});

test("varies beds and neighborhood day to day when it can", () => {
  const a = cand("Bushwick", { beds: 1, actual_rent: 3000 });
  const b = cand("Bushwick", { beds: 2, actual_rent: 4200 });
  const placed = [{ date: "2026-12-03", neighborhood: "Bushwick", beds: 1, actual_rent: 3000, building_key: "x" }];
  assert.equal(pickForDate("2026-12-04", [a, b], placed)?.id, b.id);
});

test("empty pool yields an empty plan, not an error", () => {
  assert.deepEqual(planQueue(dates("2026-12-04", 5), [], []), []);
});

test("daysQueued counts consecutive days from today and stops at a gap", () => {
  const taken = ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-07"];
  assert.equal(daysQueued("2026-12-03", taken, addDays), 3);
  assert.equal(daysQueued("2026-12-02", taken, addDays), 0);
});

test("MIN_QUEUE_PHOTOS is 5", async () => {
  const { MIN_QUEUE_PHOTOS } = await import("./picker");
  assert.equal(MIN_QUEUE_PHOTOS, 5);
});

test("wild cards run on Wednesdays only, everyday is the Wednesday fallback", () => {
  const pool: Candidate[] = [];
  for (const h of ["Bushwick", "Astoria", "Mott Haven", "Chelsea"]) for (let i = 0; i < 10; i++) pool.push(cand(h));
  for (let i = 0; i < 3; i++) pool.push(cand("Tribeca", { category: "luxury" }));
  // 2026-12-07 (Mon) .. 2026-12-27: Wednesdays are 9th, 16th, 23rd.
  const plan = planQueue(dates("2026-12-07", 21), pool, []);
  const wild = plan.filter((p) => p.listing.category === "luxury").map((p) => p.date);
  assert.deepEqual(wild, ["2026-12-09", "2026-12-16", "2026-12-23"]);

  // Out of wild cards: the next Wednesday still gets a round.
  const next = planQueue(["2026-12-30"], pool.filter((c) => c.category !== "luxury"), []);
  assert.equal(next.length, 1);
});

test("wild cards are never spent on ordinary days", () => {
  const pool = [cand("Tribeca", { category: "oddity" })];
  assert.equal(pickForDate("2026-12-08", pool, []), null); // Tuesday
});
