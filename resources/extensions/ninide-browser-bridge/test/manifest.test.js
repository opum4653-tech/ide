import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const extensionRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(extensionRoot, "manifest.json"), "utf8"));

test("manifest uses the structured extension layout", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background.service_worker, "src/background/background.js");
  assert.equal(manifest.background.type, "module");
  assert.equal(manifest.action.default_popup, "src/popup/popup.html");
});

test("every manifest-referenced file exists and uses folders", () => {
  const references = [
    manifest.background.service_worker,
    manifest.action.default_popup,
  ];
  for (const reference of references) {
    assert.ok(reference.includes("/"), `${reference} should live inside a folder`);
    assert.equal(existsSync(join(extensionRoot, reference)), true, `${reference} is missing`);
  }
});

test("popup HTML references local stylesheet and module script", () => {
  const popupPath = join(extensionRoot, manifest.action.default_popup);
  const html = readFileSync(popupPath, "utf8");
  assert.match(html, /href="popup\.css"/);
  assert.match(html, /type="module" src="popup\.js"/);
  assert.equal(existsSync(join(dirname(popupPath), "popup.css")), true);
  assert.equal(existsSync(join(dirname(popupPath), "popup.js")), true);
});

test("ships a dedicated test folder", () => {
  assert.equal(existsSync(join(extensionRoot, "test")), true);
  assert.equal(existsSync(join(extensionRoot, "test", "config.test.js")), true);
});
