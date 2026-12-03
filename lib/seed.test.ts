import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSeed, parseCsv, stripUnit } from "./seed";

const header = "address,unit,neighborhood,beds,baths,rent,photo_url,lifecycle_changed_at,exr_listing_url,concession";

test("stripUnit", () => {
  assert.equal(stripUnit("12 Main St #3C"), "12 Main St");
  assert.equal(stripUnit("12 Main St, Apt 4"), "12 Main St");
  assert.equal(stripUnit("12 Main St Unit 2R"), "12 Main St");
  assert.equal(stripUnit("1 Unity Plaza"), "1 Unity Plaza");
});

test("CSV with quotes and commas parses", () => {
  const rows = parseCsv(`a,b\n"x, y","he said ""hi"""\r\n1,2\n`);
  assert.deepEqual(rows, [{ a: "x, y", b: 'he said "hi"' }, { a: "1", b: "2" }]);
});

test("allow-list: extra columns (unit, concession) never reach the row", () => {
  const csv = `${header}\n"88 Wyckoff Ave #2",2,Bushwick,2,1,3100,https://cdn.example/a.jpg,2026-09-01 12:00:00+00,https://exr/1,"1 month free"`;
  const { rows } = parseSeed(csv);
  assert.equal(rows.length, 1);
  const r = rows[0] as unknown as Record<string, unknown>;
  assert.equal(r.address, "88 Wyckoff Ave");
  assert.equal(r.unit, undefined);
  assert.equal(r.concession, undefined);
  assert.equal(r.leased_at, "2026-09-01");
  assert.equal(r.city, "Brooklyn");
  assert.equal(r.source, "exr_archive");
  assert.equal(r.listing_brokerage, "EXR");
  assert.deepEqual(r.photos, ["https://cdn.example/a.jpg"]);
});

test("filters: canonical neighborhoods, Ridgewood in, Hunters Point out, dupes out", () => {
  const csv = [
    header,
    `1 A St,,Bed-Stuy,1,1,2500,https://p/1.jpg,,https://exr/a,`,
    `2 B St,,Ridgewood,1,1,2400,https://p/2.jpg,,https://exr/b,`,
    `3 C St,,Hunters Point,1,1,3900,https://p/3.jpg,,https://exr/c,`,
    `4 D St,,Bushwick,1,1,2600,,,https://exr/d,`,
    `1 A St,,Bed-Stuy,1,1,2500,https://p/1.jpg,,https://exr/a,`,
  ].join("\n");
  const { rows, skipped } = parseSeed(csv);
  assert.deepEqual(rows.map((r) => r.neighborhood), ["Bedford-Stuyvesant", "Ridgewood"]);
  assert.equal(rows[1].city, "Queens");
  assert.deepEqual(skipped, { "outside the game's area": 1, "no photo": 1, "duplicate in file": 1 });
});

test("JSON input works too", () => {
  const { rows } = parseSeed(
    JSON.stringify([{ address: "5 E St", neighborhood: "Williamsburg", beds: 0, baths: 1, rent: 2900, photo_url: "https://p/5.jpg", exr_listing_url: "https://exr/e" }])
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].beds, 0);
});
