import { test } from "node:test";
import assert from "node:assert/strict";
import { CTA, GEOMETRY, MARK, cleanEdition, parseFormat, teaserFields, type TeaserListing } from "./export-layout";

const base: TeaserListing = {
  neighborhood: "Bushwick",
  city: "Brooklyn",
  beds: 1,
  baths: 1,
  transit: "L Jefferson St · 4 min walk",
  amenities: ["Laundry in building", "Roof deck", "Dishwasher", "Gym"],
  photos: ["https://example.com/a.jpg"],
  listing_brokerage: "EXR",
  category: "everyday",
};

test("the export says nothing about the rent", () => {
  const f = teaserFields({ ...base, rent: 3450 } as TeaserListing, "42");
  const text = [f.series, f.kicker, f.neighborhood, ...f.clues.flatMap(c => [c.label, c.value]), ...f.footer, f.alt].join(" ");
  assert.doesNotMatch(text, /\$|3450|3,450/);
});

test("series label, clues and CTA", () => {
  const f = teaserFields(base, "42");
  assert.equal(f.series, "What's the Rent? #42");
  assert.equal(f.kicker, "Brooklyn");
  assert.deepEqual(f.clues.map(c => c.label), ["Layout", "Trains", "Has"]);
  assert.equal(f.clues[2].value.split(" · ").length, 3);
  assert.deepEqual(f.footer, [CTA]);
});

test("wild cards keep the category name, quietly", () => {
  assert.equal(teaserFields({ ...base, category: "oddity" }, null).kicker, "Brooklyn · Wild card");
  assert.equal(teaserFields({ ...base, category: "oddity" }, null).series, "What's the Rent?");
});

test("other brokers' rounds carry the 175.25 credit in the footer and alt text", () => {
  const f = teaserFields({ ...base, listing_brokerage: "Corcoran" }, null);
  assert.deepEqual(f.footer, [CTA, "Listing provided by Corcoran"]);
  assert.match(f.alt, /Listing provided by Corcoran/);
});

test("missing optional clues are hidden, studio wording", () => {
  const f = teaserFields({ ...base, beds: 0, transit: null, amenities: null, photos: [] }, null);
  assert.deepEqual(f.clues.map(c => c.label), ["Layout"]);
  assert.equal(f.clues[0].value, "Studio · 1 bath");
  assert.equal(f.photo, null);
  assert.doesNotMatch(f.alt, /Listing photo/);
});

test("edition and format parsing", () => {
  assert.equal(cleanEdition("42"), "42");
  assert.equal(cleanEdition("42<script>"), null);
  assert.equal(cleanEdition(null), null);
  assert.equal(parseFormat("story"), "story");
  assert.equal(parseFormat("anything"), "feed");
});

test("grid and mark match Brand Kit v1.0", () => {
  assert.equal(MARK.path, "M30 80V34Q30 18 49 18H75V36H54Q47 36 47 45V80Z");
  assert.equal(MARK.stampViewBox, "11.5 8 82 82");
  for (const g of Object.values(GEOMETRY)) {
    assert.ok(g.bodyY + g.photoH + 32 + 30 + 4 + 88 + 16 + 3 * 67 <= g.bodyMaxY, "body fits");
    assert.ok(g.footerY + 38 + 10 + 32 <= g.footerRuleY + 130, "footer fits");
  }
  assert.equal(GEOMETRY.feed.height, 1350);
  assert.equal(GEOMETRY.story.height, 1920);
});
