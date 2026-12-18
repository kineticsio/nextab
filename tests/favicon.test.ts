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

test("Blackbox shortcuts use the bundled logo even when offline", (t) => {
  Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));
  const img = { naturalWidth: 512, naturalHeight: 512 } as HTMLImageElement;
  loadFavicon(img, "https://www.blackbox.ai/", undefined, "Blackbox AI", "shortcut");
  assert.equal(img.src, "./blackbox.png");
  img.onload!(new Event("load"));
});

test("monograms escape markup and preserve non-BMP initials", () => {
  assert.match(decodeURIComponent(fallbackMonogram("site.example", "<test")), />&lt;<\/text>/);
  assert.match(decodeURIComponent(fallbackMonogram("site.example", "🦋")), />🦋<\/text>/);
});

test("favourites upgrade a cached small icon and keep the working fallback", (t) => {
  Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));
  const img = { naturalWidth: 16, naturalHeight: 16 } as HTMLImageElement;
  const url = "https://www.youtube.com/";
  loadFavicon(img, url);
  const original = img.src;
  img.onload!(new Event("load"));
  loadFavicon(img, url, undefined, "YouTube", "shortcut");
  assert.match(img.src, /^https:\/\/www\.youtube\.com\/.*144x144\.png$/);
  img.onerror!(new Event("error"));
  assert.equal(img.src, original);
  img.onload!(new Event("load"));
});

test("other shortcut domains try their own touch icon without sharing the page path", (t) => {
  Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));
  const img = { naturalWidth: 180, naturalHeight: 180 } as HTMLImageElement;
  loadFavicon(img, "https://news.example/posts?q=private", undefined, "News", "shortcut");
  assert.equal(img.src, "https://news.example/apple-touch-icon.png");
  assert.equal(img.referrerPolicy, "no-referrer");
  img.onload!(new Event("load"));
});
