import { test } from "node:test";
import assert from "node:assert/strict";
import { buildShareText } from "./share";

test("share line: monochrome blocks, score, clue, no rent", () => {
  const text = buildShareText({
    edition: 42,
    score: 912,
    bands: ["cold", "warm", "close", "veryClose"],
    guessesUsed: 4,
    neighborhood: "Bushwick",
    beds: 1,
  });
  assert.equal(text, "What's the Rent? #42\nBushwick · 1 bed\n▂▄▆█ 912/1000 in 4 guesses\ngame.resios.co");
  assert.doesNotMatch(text, /\$/);
  assert.doesNotMatch(text, /[🟩🟨🟥🟢🟠🔴]/u);
});

test("share line without clue, studio, single guess", () => {
  assert.equal(
    buildShareText({ edition: 1, score: 1000, bands: ["exact"], guessesUsed: 1 }),
    "What's the Rent? #1\n█ 1000/1000 in 1 guess\ngame.resios.co"
  );
  assert.match(
    buildShareText({ edition: 2, score: 10, bands: ["cold"], guessesUsed: 1, neighborhood: "Ridgewood", beds: 0 }),
    /Ridgewood · Studio/
  );
});

test("wild card rounds say so in the share text", () => {
  const t = buildShareText({ edition: 50, score: 700, bands: ["warm"], guessesUsed: 2, wildcard: true });
  assert.ok(t.startsWith("What's the Rent? #50 · Wild card Wednesday"), t);
});
