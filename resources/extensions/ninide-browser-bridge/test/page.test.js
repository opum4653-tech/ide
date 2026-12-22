import assert from "node:assert/strict";
import test from "node:test";
import * as page from "../src/background/page.js";

test("exports all in-page worker functions", () => {
  const expected = [
    "snapshotInPage",
    "clickInPage",
    "fillInPage",
    "selectInPage",
    "hoverInPage",
    "pressKeyInPage",
    "scrollInPage",
    "getTextInPage",
    "waitCheckInPage",
    "evaluateInPage",
  ];
  for (const name of expected) {
    assert.equal(typeof page[name], "function", `${name} should be exported`);
  }
});
