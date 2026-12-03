import { test } from "node:test";
import assert from "node:assert/strict";
import { creditLine, isExrBrokerage, rentLabel } from "./credit";

test("EXR listings carry no credit line", () => {
  assert.equal(creditLine("EXR"), null);
  assert.equal(creditLine("exr Real Estate"), null);
  assert.equal(creditLine(null), null);
  assert.equal(creditLine("  "), null);
});

test("other brokers get the 175.25 wording", () => {
  assert.equal(creditLine("Corcoran"), "Listing provided by Corcoran");
  assert.equal(isExrBrokerage("Exrtra Realty"), false);
});

test("rent label", () => {
  assert.equal(rentLabel("listed"), "Listed rent");
  assert.equal(rentLabel("leased"), "Leased rent");
  assert.equal(rentLabel(undefined), "Listed rent");
});
