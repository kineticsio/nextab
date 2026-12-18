import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { localSiteIcon, selectTopSites } from "../src/adapters/top-sites.ts";

test("top sites are optional on supported browsers and never require history", () => {
  for (const target of ["chromium", "firefox", "safari"]) {
    const manifest = JSON.parse(readFileSync(new URL(`../manifests/manifest.${target}.json`, import.meta.url), "utf8"));
    assert(!manifest.permissions.includes("topSites"));
    assert(!manifest.permissions.includes("history"));
    assert(!manifest.permissions.includes("favicon"));
    assert.equal(manifest.optional_permissions?.includes("favicon") ?? false, target === "chromium");
    assert.equal(manifest.optional_permissions?.includes("topSites") ?? false, target !== "safari");
  }
});

test("Chromium encodes the full site URL only in the local icon endpoint", () => {
  const page = "https://site.example/path?a=1&b=2#section";
  const icon = new URL(localSiteIcon(page, undefined, "chrome-extension://test/_favicon/")!);
  assert.equal(icon.protocol, "chrome-extension:");
  assert.equal(icon.pathname, "/_favicon/");
  assert.equal(icon.searchParams.get("pageUrl"), page);
  assert.equal(icon.searchParams.get("size"), "128");
});

test("Firefox icons stay local and remote icon URLs are ignored", () => {
  const url = "https://site.example/";
  const favicon = "data:image/png;base64,AAAA";
  const [item] = selectTopSites([{url, favicon}], new Set(), [], () => false);
  assert.equal(localSiteIcon(item.url, item.favicon), favicon);
  assert.equal(localSiteIcon(url, "https://site.example/icon.ico"), undefined);
  assert.equal(localSiteIcon(url, undefined, "https://remote.example/"), undefined);
  assert.equal(localSiteIcon(url), undefined);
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

test("show at most six frequent sites, skipping hidden entries before counting", () => {
  const items = Array.from({length: 25}, (_, i) => ({url: `https://site${i}.example`}));
  const sites = selectTopSites(items, new Set(["site0.example"]), [], () => false);
  assert.deepEqual(sites.map(site => site.name), items.slice(1, 7).map(item => new URL(item.url).hostname));
});
