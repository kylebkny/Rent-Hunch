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

test("filters: all five boroughs in, marketing names folded, junk names out, dupes out", () => {
  const csv = [
    header,
    `1 A St,,Bed-Stuy,1,1,2500,https://p/1.jpg,,https://exr/a,`,
    `2 B St,,Ridgewood,1,1,2400,https://p/2.jpg,,https://exr/b,`,
    `3 C St,,Hunters Point,1,1,3900,https://p/3.jpg,,https://exr/c,`,
    `4 D St,,Bushwick,1,1,2600,,,https://exr/d,`,
    `1 A St,,Bed-Stuy,1,1,2500,https://p/1.jpg,,https://exr/a,`,
    `5 E St,,Mott Haven,2,1,2800,https://p/5.jpg,,https://exr/e,`,
    `6 F St,,Little Haiti,1,1,2300,https://p/6.jpg,,https://exr/f,`,
    `7 G St,,a brand new development at 7 G St,1,1,2700,https://p/7.jpg,,https://exr/g,`,
  ].join("\n");
  const { rows, skipped } = parseSeed(csv);
  assert.deepEqual(rows.map((r) => r.neighborhood), [
    "Bedford-Stuyvesant", "Ridgewood", "Long Island City", "Mott Haven", "Flatbush",
  ]);
  assert.deepEqual(rows.map((r) => r.city), ["Brooklyn", "Queens", "Queens", "Bronx", "Brooklyn"]);
  assert.ok(rows.every((r) => r.transit.length > 0), "every seeded row gets a train clue");
  assert.deepEqual(skipped, { "no photo": 1, "duplicate in file": 1, "unknown neighborhood": 1 });
});

test("JSON input works too", () => {
  const { rows } = parseSeed(
    JSON.stringify([{ address: "5 E St", neighborhood: "Williamsburg", beds: 0, baths: 1, rent: 2900, photo_url: "https://p/5.jpg", exr_listing_url: "https://exr/e" }])
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].beds, 0);
});

test("the EXR link overrules a neighborhood copied from another listing", () => {
  const { rows } = parseSeed(
    JSON.stringify([{ address: "228 E 135th St", neighborhood: "Crown Heights", beds: 1, baths: 1, rent: 3000, photo_url: "https://p/1.jpg", exr_listing_url: "https://www.exrplatform.com/listings/1-bed-apartment-in-port-morris-the-bronx-ny/019cd3ac-7e2b-7318-9659-ec1a4616bcd4" }])
  );
  assert.equal(rows[0].neighborhood, "Port Morris");
  assert.equal(rows[0].city, "Bronx");
  assert.equal(rows[0].transit, "6");
});
