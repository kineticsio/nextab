import assert from "node:assert/strict";
import test from "node:test";
import { fallbackMonogram, loadFavicon } from "../src/adapters/favicon.ts";

test("a working fallback origin is preferred and stale errors are ignored", (t) => {
  Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));
  const img = { naturalWidth: 16, naturalHeight: 16 } as HTMLImageElement;
  loadFavicon(img, "https://site.example/page");
  assert.equal(img.src, "https://site.example/favicon.ico");
  const stale = img.onerror!;
  img.onerror!(new Event("error"));
  assert.equal(img.src, "https://www.site.example/favicon.ico");
  stale.call(img, new Event("error"));
  img.onload!(new Event("load"));
  const next = {} as HTMLImageElement;
  loadFavicon(next, "https://site.example/other");
  assert.equal(next.src, "https://www.site.example/favicon.ico");
  next.onerror!(new Event("error"));
  assert.match(next.src, /^data:image\/svg\+xml/);
});

test("monograms escape markup and preserve non-BMP initials", () => {
  assert.match(decodeURIComponent(fallbackMonogram("site.example", "<test")), />&lt;<\/text>/);
  assert.match(decodeURIComponent(fallbackMonogram("site.example", "🦋")), />🦋<\/text>/);
});
