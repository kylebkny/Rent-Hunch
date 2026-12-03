import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchAll, chunks, PAGE_SIZE } from "./fetch-all";

test("fetchAll keeps paging past the 1,000-row cap", async () => {
  const total = PAGE_SIZE * 2 + 37;
  const rows = Array.from({ length: total }, (_, i) => i);
  const calls: [number, number][] = [];
  const got = await fetchAll<number>(async (from, to) => {
    calls.push([from, to]);
    return { data: rows.slice(from, to + 1), error: null };
  });
  assert.equal(got.length, total);
  assert.equal(calls.length, 3);
});

test("fetchAll stops after an exactly-full last page", async () => {
  const rows = Array.from({ length: PAGE_SIZE }, (_, i) => i);
  const got = await fetchAll<number>(async (from, to) => ({ data: rows.slice(from, to + 1), error: null }));
  assert.equal(got.length, PAGE_SIZE);
});

test("chunks splits evenly with a remainder", () => {
  assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});
