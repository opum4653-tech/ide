import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PORT,
  DEFAULT_TOKEN,
  isHttpUrl,
  normalizeConfig,
  normalizePort,
  normalizeToken,
  requireHttpUrl,
  requireSelector,
} from "../src/shared/config.js";

test("ships the default bridge port and token", () => {
  assert.equal(DEFAULT_PORT, 47823);
  assert.equal(typeof DEFAULT_TOKEN, "string");
  assert.ok(DEFAULT_TOKEN.length >= 32);
});

test("normalizes missing or invalid values to the built-in defaults", () => {
  assert.deepEqual(normalizeConfig({}), { port: DEFAULT_PORT, token: DEFAULT_TOKEN });
  assert.deepEqual(normalizeConfig({ port: 80, token: "   " }), { port: DEFAULT_PORT, token: DEFAULT_TOKEN });
  assert.deepEqual(normalizeConfig({ port: 49000, token: " custom " }), { port: 49000, token: "custom" });
  assert.equal(normalizePort("not-a-port"), DEFAULT_PORT);
  assert.equal(normalizeToken(""), DEFAULT_TOKEN);
});

test("accepts only http and https URLs", () => {
  assert.equal(isHttpUrl("https://example.com"), true);
  assert.equal(isHttpUrl("http://localhost:3000"), true);
  assert.equal(isHttpUrl("file:///tmp/a.html"), false);
  assert.equal(requireHttpUrl(" https://example.com "), "https://example.com");
  assert.throws(() => requireHttpUrl("javascript:alert(1)"), /Only http/);
});

test("builds element selectors from refs and CSS selectors", () => {
  assert.equal(requireSelector({ selector: "#save" }), "#save");
  assert.equal(requireSelector({ ref: "12" }), '[data-ninide-ref="12"]');
  assert.throws(() => requireSelector({}), /Pass 'ref'/);
});
