import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { selectTopSites } from "../src/adapters/top-sites.ts";

test("top sites are optional on supported browsers and never require history", () => {
  for (const target of ["chromium", "firefox", "safari"]) {
    const manifest = JSON.parse(readFileSync(new URL(`../manifests/manifest.${target}.json`, import.meta.url), "utf8"));
    assert(!manifest.permissions.includes("topSites"));
    assert(!manifest.permissions.includes("history"));
    assert.equal(manifest.optional_permissions?.includes("topSites") ?? false, target !== "safari");
  }
});

test("filter unsafe, duplicate, hidden and blocked entries before applying local order", () => {
  const sites = selectTopSites([
    {url: "https://www.one.example/", title: " First "}, {url: "https://one.example/other"},
    {url: "chrome://settings"}, {url: "javascript:void(0)"}, {url: "invalid"},
    {url: "https://user:pass@private.example"}, {url: "https://blocked.example"},
    {url: "https://hidden.example"}, {url: "https://two.example"}
  ], new Set(["hidden.example"]), ["missing.example", "two.example", "two.example"],
  url => url.includes("blocked.example"));
  assert.deepEqual(sites.map(s => s.name), ["two.example", "First"]);
});

test("limit the displayed list to 20 distinct sites", () => {
  const items = Array.from({length: 25}, (_, i) => ({url: `https://site${i}.example`}));
  assert.equal(selectTopSites(items, new Set(), [], () => false).length, 20);
});
