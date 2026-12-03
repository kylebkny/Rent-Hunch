import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStreetEasyUrl, parseListingHtml } from "./streeteasy";

test("parseStreetEasyUrl: hyphenated borough token", () => {
  const parts = parseStreetEasyUrl("https://streeteasy.com/building/119-north-11-street-brooklyn/3c");
  assert.deepEqual(parts, {
    address: "119 North 11 Street",
    unit: "3C",
    borough: "Brooklyn",
    canonicalUrl: "https://streeteasy.com/building/119-north-11-street-brooklyn/3c",
  });
});

// Regression: some StreetEasy slugs separate the borough token with an
// underscore instead of a hyphen (e.g. "…-new_york"). Before the fix this
// left `borough` null and left the stray "New_york" token stuck onto the
// end of `address`, which in turn corrupted the address handed to the
// client-side geocoder and silently starved the neighborhood field.
test("parseStreetEasyUrl: underscore-separated borough token", () => {
  const parts = parseStreetEasyUrl(
    "https://streeteasy.com/building/500-west-21st-street-new_york/garden-a?utm_source=web"
  );
  assert.deepEqual(parts, {
    address: "500 West 21st Street",
    unit: "GARDEN-A",
    borough: "Manhattan",
    canonicalUrl: "https://streeteasy.com/building/500-west-21st-street-new_york/garden-a",
  });
});

test("parseStreetEasyUrl: underscore borough token matches its hyphenated equivalent", () => {
  const underscored = parseStreetEasyUrl(
    "https://streeteasy.com/building/123-45-street-staten_island/1a"
  );
  const hyphenated = parseStreetEasyUrl(
    "https://streeteasy.com/building/123-45-street-staten-island/1a"
  );
  assert.equal(underscored?.address, hyphenated?.address);
  assert.equal(underscored?.borough, hyphenated?.borough);
  assert.equal(underscored?.borough, "Staten Island");
});

test("parseStreetEasyUrl: named building has no address to geocode", () => {
  const parts = parseStreetEasyUrl("https://streeteasy.com/building/the-nathaniel/12b");
  assert.equal(parts?.address, null);
  assert.equal(parts?.unit, "12B");
});

test("parseStreetEasyUrl: opaque rental id has nothing to read from the slug", () => {
  const parts = parseStreetEasyUrl("https://streeteasy.com/rental/1234567");
  assert.deepEqual(parts, {
    address: null,
    unit: null,
    borough: null,
    canonicalUrl: "https://streeteasy.com/rental/1234567",
  });
});

test("parseListingHtml: longest whitelist match wins over a shorter substring", () => {
  const html = `
    <html><head>
      <meta property="og:title" content="1 Bed in East Flatbush" />
      <meta property="og:description" content="Sunny 1 bed in East Flatbush, Brooklyn. $2,800/mo." />
    </head><body>Rent $2,800/mo. 1 bed, 1 bath.</body></html>
  `;
  const fields = parseListingHtml(html);
  assert.equal(fields.neighborhood, "East Flatbush");
  assert.equal(fields.borough, "Brooklyn");
  assert.equal(fields.rent, 2800);
});

test("parseListingHtml: falls back to \"in X, Borough\" copy when not in the whitelist", () => {
  const html = `
    <html><head>
      <meta property="og:description" content="Charming studio in Vinegar Hill, Brooklyn." />
    </head><body>Studio apartment.</body></html>
  `;
  const fields = parseListingHtml(html);
  assert.equal(fields.neighborhood, "Vinegar Hill");
  assert.equal(fields.borough, "Brooklyn");
});

test("parseListingHtml: JSON-LD address feeds address/borough independent of the neighborhood match", () => {
  const html = `
    <html><head>
      <script type="application/ld+json">
        ${JSON.stringify({
          "@type": "Apartment",
          address: { streetAddress: "500 West 21st Street", addressLocality: "New York" },
          offers: { price: 5200 },
          numberOfBedrooms: 1,
          numberOfBathroomsTotal: 1,
        })}
      </script>
      <meta property="og:description" content="Located in Chelsea, Manhattan." />
    </head><body></body></html>
  `;
  const fields = parseListingHtml(html);
  assert.equal(fields.address, "500 West 21st Street");
  assert.equal(fields.rent, 5200);
  assert.equal(fields.neighborhood, "Chelsea");
});

// Regression: every StreetEasy listing page carries site-wide "explore other
// neighborhoods" nav/footer boilerplate, unrelated to the specific listing.
// A blind longest-match search across the whole page previously let a long,
// common name in that boilerplate (e.g. "Bedford-Stuyvesant") beat the
// listing's real, shorter neighborhood named in its own title/description —
// reported as imports "getting stuck on Bed-Stuy" regardless of the actual
// listing.
test("parseListingHtml: title/description neighborhood beats boilerplate nav elsewhere on the page", () => {
  const html = `
    <html><head>
      <meta property="og:title" content="2 Bed in Bushwick, Brooklyn | StreetEasy" />
      <meta property="og:description" content="Bright 2 bedroom in Bushwick, Brooklyn. $3,200/mo, 2 bed, 1 bath." />
    </head><body>
      <main>Bright 2 bedroom in Bushwick, Brooklyn. $3,200/mo, 2 bed, 1 bath.</main>
      <footer>
        <nav>Explore other neighborhoods: Williamsburg, Greenpoint, Bushwick,
        Bedford-Stuyvesant, Crown Heights, Park Slope, Prospect Heights,
        Clinton Hill, Fort Greene.</nav>
      </footer>
    </body></html>
  `;
  const fields = parseListingHtml(html);
  assert.equal(fields.neighborhood, "Bushwick");
});

test("parseListingHtml: falls back to full page text when title/description name nothing", () => {
  const html = `<html><body>Cozy studio in Prospect Heights, Brooklyn. $2,400/mo.</body></html>`;
  const fields = parseListingHtml(html);
  assert.equal(fields.neighborhood, "Prospect Heights");
});

// Brooklyn/Manhattan is the focus, but Queens/Bronx/Staten Island listings
// should get the same reliable whitelist match — not just the "in X,
// Borough" regex fallback, which depends on that exact phrasing appearing.
test("parseListingHtml: whitelist match covers Queens, Bronx, and Staten Island too", () => {
  const astoria = `
    <html><head>
      <meta property="og:title" content="Renovated 1 Bed near Astoria Park | StreetEasy" />
      <meta property="og:description" content="Renovated 1 bedroom close to Astoria Park and the water. $2,300/mo." />
    </head><body>Renovated 1 bedroom. $2,300/mo.</body></html>
  `;
  assert.equal(parseListingHtml(astoria).neighborhood, "Astoria");

  const riverdale = `
    <html><head>
      <meta property="og:title" content="Spacious 2 Bed, Riverdale views | StreetEasy" />
      <meta property="og:description" content="Spacious 2 bedroom overlooking the Riverdale hills. $2,000/mo." />
    </head><body>Spacious 2 bedroom. $2,000/mo.</body></html>
  `;
  assert.equal(parseListingHtml(riverdale).neighborhood, "Riverdale");

  const stGeorge = `
    <html><head>
      <meta property="og:title" content="2 Bed steps from the St. George ferry | StreetEasy" />
      <meta property="og:description" content="2 bedroom steps from the St. George ferry terminal. $2,100/mo." />
    </head><body>2 bedroom. $2,100/mo.</body></html>
  `;
  assert.equal(parseListingHtml(stGeorge).neighborhood, "St. George");
});

test("parseListingHtml: Bed-Stuy alias resolves to the canonical name", () => {
  const html = `<meta property="og:title" content="1 bed in Bed-Stuy, Brooklyn">`;
  assert.equal(parseListingHtml(html).neighborhood, "Bedford-Stuyvesant");
});

test("parseListingHtml: East Williamsburg beats Williamsburg", () => {
  const html = `<meta property="og:title" content="Loft in East Williamsburg, Brooklyn">`;
  assert.equal(parseListingHtml(html).neighborhood, "East Williamsburg");
});

test("parseListingHtml: Ridgewood (Queens) is recognized", () => {
  const html = `<meta property="og:description" content="2 bed rental in Ridgewood, Queens">`;
  const f = parseListingHtml(html);
  assert.equal(f.neighborhood, "Ridgewood");
  assert.equal(f.borough, "Queens");
});

test("parseListingHtml: listing brokerage credit", () => {
  const html = `<div>$3,200/mo</div><div>Listing by Corcoran Group</div><div>Report listing</div>`;
  assert.equal(parseListingHtml(html).brokerage, "Corcoran Group");
  assert.equal(parseListingHtml(`<p>no credit here</p>`).brokerage, null);
});
