import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalNeighborhood, resolveNeighborhood, boroughOf } from "./neighborhood-canon";

test("aliases map to one spelling", () => {
  assert.equal(canonicalNeighborhood("Bed-Stuy"), "Bedford-Stuyvesant");
  assert.equal(canonicalNeighborhood("bedford stuyvesant"), "Bedford-Stuyvesant");
  assert.equal(canonicalNeighborhood("Northside"), "Williamsburg");
  assert.equal(canonicalNeighborhood("  east williamsburg "), "East Williamsburg");
  assert.equal(canonicalNeighborhood("Ridgewood"), "Ridgewood");
  assert.equal(canonicalNeighborhood("Narnia"), null);
  assert.equal(canonicalNeighborhood(null), null);
});

test("geocode wins when recognized", () => {
  assert.deepEqual(
    resolveNeighborhood({ geocoded: "East Williamsburg", page: "Williamsburg" }),
    { value: "East Williamsburg", source: "geocode" }
  );
});

test("unrecognized geocode does not overwrite a recognized page value", () => {
  assert.deepEqual(
    resolveNeighborhood({ geocoded: "Some Micro-Hood", page: "Bushwick" }),
    { value: "Bushwick", source: "page" }
  );
});

test("missing geocode never blanks the page value (the reported bug)", () => {
  assert.deepEqual(resolveNeighborhood({ geocoded: null, page: "Bushwick" }), {
    value: "Bushwick",
    source: "page",
  });
});

test("raw geocode is kept when nothing else exists", () => {
  assert.deepEqual(resolveNeighborhood({ geocoded: "Some Micro-Hood", page: null }), {
    value: "Some Micro-Hood",
    source: "geocode",
  });
  assert.deepEqual(resolveNeighborhood({}), { value: null, source: "none" });
});

test("boroughOf", () => {
  assert.equal(boroughOf("Ridgewood"), "Queens");
  assert.equal(boroughOf("Bed-Stuy"), "Brooklyn");
  assert.equal(boroughOf("Chelsea"), "Manhattan");
});
