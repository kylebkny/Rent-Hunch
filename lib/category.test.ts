import { test } from "node:test";
import assert from "node:assert/strict";
import { isWildcardDay, isWildcard, isCategory } from "./category";

test("isWildcardDay: Wednesdays only", () => {
  assert.equal(isWildcardDay("2026-12-02"), true); // Wed
  assert.equal(isWildcardDay("2026-12-03"), false);
  assert.equal(isWildcardDay("2026-12-09"), true);
  assert.equal(isWildcardDay("2027-01-06"), true);
});

test("isWildcard / isCategory", () => {
  assert.equal(isWildcard("everyday"), false);
  assert.equal(isWildcard(null), false);
  assert.equal(isWildcard("luxury"), true);
  assert.equal(isCategory("oddity"), true);
  assert.equal(isCategory("weird"), false);
});
