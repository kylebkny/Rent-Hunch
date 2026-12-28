import { test } from "node:test";
import assert from "node:assert/strict";
import { exrLinkLocation, withLinkLocation, locationRepair, cardEnd } from "./location";

const id = "019e9988-baea-7003-9356-b59da2845671";
const link = (slug: string) => `https://www.exrplatform.com/listings/${slug}/${id}`;

test("the EXR link names the neighborhood; our map decides the borough", () => {
  // Real listing (647 Courtlandt Ave): EXR files Melrose under Manhattan.
  assert.deepEqual(exrLinkLocation(link("2-beds-apartment-in-melrose-manhattan-ny")), { neighborhood: "Melrose", borough: "Bronx" });
  assert.deepEqual(exrLinkLocation(link("2-beds-apartment-in-port-morris-the-bronx-us")), { neighborhood: "Port Morris", borough: "Bronx" });
  assert.deepEqual(exrLinkLocation(link("4-bed-in-prospect-lefferts-gardens-ny")), { neighborhood: "Prospect Lefferts Gardens", borough: "Brooklyn" });
  assert.deepEqual(exrLinkLocation(link("1-bed-apartment-in-hells-kitchen-manhattan-ny")), { neighborhood: "Hell's Kitchen", borough: "Manhattan" });
  assert.deepEqual(exrLinkLocation(link("1-bed-apartment-in-south-williamsburg-brooklyn-us")), { neighborhood: "Williamsburg", borough: "Brooklyn" });
  assert.deepEqual(exrLinkLocation(link("1-bed-apartment-in-west-harlem-manhattan-us")), { neighborhood: "Harlem", borough: "Manhattan" });
});

test("no usable neighborhood in the link means no answer, not a guess", () => {
  assert.equal(exrLinkLocation(link("2-beds-apartment-in-brooklyn-us")), null);
  assert.equal(exrLinkLocation(link("1-bed-apartment-in-journal-square-jersey-city-nj")), null);
  assert.equal(exrLinkLocation("https://www.exrplatform.com/listings/123/some-building"), null);
  assert.equal(exrLinkLocation(null), null);
});

test("a scraped neighborhood that bled in from another card is overruled", () => {
  const raw = { neighborhood: "Prospect Lefferts Gardens", borough: "Brooklyn", exr_listing_url: link("2-beds-apartment-in-melrose-manhattan-ny") };
  const fixed = withLinkLocation(raw);
  assert.equal(fixed.neighborhood, "Melrose");
  assert.equal(fixed.borough, "Bronx");
});

test("repair: fixes a wrong borough, including the derived train clue", () => {
  assert.deepEqual(
    locationRepair({ neighborhood: "Prospect Lefferts Gardens", city: "Brooklyn", transit: "B/Q, S, 2/5", exr_listing_url: link("2-beds-apartment-in-melrose-manhattan-ny") }),
    { neighborhood: "Melrose", city: "Bronx", transit: "2/5" }
  );
});

test("repair: hand-written trains and same-borough edits are left alone", () => {
  const r = locationRepair({ neighborhood: "Bushwick", city: "Brooklyn", transit: "6 at Brook Av", exr_listing_url: link("1-bed-apartment-in-port-morris-the-bronx-us") });
  assert.deepEqual(r, { neighborhood: "Port Morris", city: "Bronx" });
  assert.equal(locationRepair({ neighborhood: "East Williamsburg", city: "Brooklyn", transit: "L, G", exr_listing_url: link("1-bed-apartment-in-bushwick-brooklyn-us") }), null);
  assert.equal(locationRepair({ neighborhood: "Melrose", city: "Bronx", transit: "2/5", exr_listing_url: link("2-beds-apartment-in-melrose-manhattan-ny") }), null);
});

test("a card's text stops where the next card's link starts", () => {
  assert.equal(cardEnd(100, [100, 900, 4000], 10_000), 900);
  assert.equal(cardEnd(900, [4000, 100, 900], 10_000), 2900);
  assert.equal(cardEnd(4000, [100, 900, 4000], 4500), 4500);
});
