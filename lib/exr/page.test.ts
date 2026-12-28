import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, extractPhotos, parseListingPage, rotate } from "./page";

const S3 = "https://s3.amazonaws.com/exrny.site-prod.media/media/listing_photos";
const imgix = (id: string, q: string) =>
  `https://exr-staging.imgix.net/${encodeURIComponent(`${S3}/${id}.jpg`)}?${q}&amp;s=abc`;
const page = (status: string, price: string, extra = "") => `
  <h1>16 West St #W1104</h1>
  <img src="${imgix("a", "width=800")}"><img src="${imgix("a", "width=100")}"><img src="${imgix("b", "width=800")}">
  <img src="https://photos.exrny.com/ads_images/1/2/c.jpg?q=75&amp;s=x">
  <img src="https://photos.exrny.com/agents/headshot_large.jpg?q=75">
  <div><span>${status}</span><div>${price}</div> <span>per month</span></div>${extra}
  <h3>Similar Listings</h3><span>No Longer Available</span>
  <img src="https://photos.exrny.com/ads_images/9/9/other-unit.jpg?q=75"><div>$1,111 per month</div>`;

test("photos: old and new folders, one per picture, none from similar listings or agents", () => {
  assert.deepEqual(extractPhotos(page("No Longer Available", "$13,000")).sort(), [
    "https://photos.exrny.com/ads_images/1/2/c.jpg",
    `${S3}/a.jpg`,
    `${S3}/b.jpg`,
  ]);
});

test("status and advertised rent come from the unit's own header", () => {
  const gone = parseListingPage(page("No Longer Available", "$13,000"));
  assert.equal(gone.availability, "gone");
  assert.equal(gone.rent, 13000);
  assert.equal(parseListingPage(page("No Longer Available", "$3,826.45")).rent, 3826);
});

test("anything short of 'No Longer Available' still counts as listed", () => {
  assert.equal(parseListingPage(page("Available on Dec 31", "$4,266")).availability, "listed");
  assert.equal(parseListingPage(page("In Contract", "$4,000")).availability, "listed");
  assert.equal(parseListingPage(page("", "$5,000")).availability, "listed");
  // Wording further down the page is not the status.
  assert.equal(parseListingPage(page("", "$5,000", "<p>Unit 2 is no longer available</p>")).availability, "listed");
});

test("a page we can't read is unknown, not gone", () => {
  assert.equal(parseListingPage("<h1>Sorry, something went wrong</h1>").availability, "unknown");
});

test("decide: gone is usable and corrects the rent", () => {
  const gone = { availability: "gone" as const, rent: 13000, photos: [] };
  assert.deepEqual(decide({ actual_rent: 10833, rent_kind: "listed" }, gone), { verdict: "ok", update: { actual_rent: 13000 } });
  assert.deepEqual(decide({ actual_rent: 13000, rent_kind: "listed" }, gone), { verdict: "ok", update: {} });
  // A hand-entered leased rent is never overwritten.
  assert.deepEqual(decide({ actual_rent: 12500, rent_kind: "leased" }, gone), { verdict: "ok", update: {} });
  assert.deepEqual(decide({ actual_rent: 3000, rent_kind: "listed" }, { ...gone, rent: 12 }), { verdict: "ok", update: {} });
});

test("decide: listed or missing pages leave the pool; unreadable ones just wait", () => {
  const p = { rent: 4000, photos: [] };
  const row = { actual_rent: 4000, rent_kind: "listed" };
  assert.deepEqual(decide(row, { ...p, availability: "listed" }), { verdict: "reject", update: { is_off_market: false } });
  assert.deepEqual(decide(row, { ...p, availability: "missing" }), { verdict: "reject", update: { is_off_market: false } });
  assert.deepEqual(decide(row, { ...p, availability: "unknown" }), { verdict: "unknown", update: {} });
});

test("rotate: covers the whole list over successive days", () => {
  const all = ["a", "b", "c", "d", "e"];
  assert.deepEqual([...new Set([0, 1, 2].flatMap((d) => rotate(all, 2, d)))].sort(), all);
  assert.deepEqual(rotate(all, 9, 3), all);
  assert.deepEqual(rotate([], 2, 1), []);
});
