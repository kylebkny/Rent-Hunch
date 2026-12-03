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

test("a 30-day plan follows the target mix when supply allows", () => {
  const pool: Candidate[] = [];
  for (const hood of ["Bushwick", "Williamsburg", "Ridgewood", "Bed-Stuy", "East Williamsburg", "Chelsea", "Astoria"]) {
    for (let i = 0; i < 20; i++) pool.push(cand(hood));
  }
  const plan = planQueue(dates("2026-12-04", 30), pool, []);
  assert.equal(plan.length, 30);
  const count = (b: string) => plan.filter((p) => mixBucket(p.listing.neighborhood) === b).length;
  const near = (b: string, target: number) =>
    assert.ok(Math.abs(count(b) - target) <= 1, `${b}: ${count(b)} vs ~${target}`);
  near("Bushwick", 6);
  near("Williamsburg", 6);
  near("Ridgewood", 4.5);
  near("Bedford-Stuyvesant", 4.5); // counted through the "Bed-Stuy" alias
  near("East Williamsburg", 3);
  near("Other", 6);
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
