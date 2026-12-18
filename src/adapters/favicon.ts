/**
 * Privacy-respecting Favicon Resolver.
 *
 * Strict Privacy Rules:
 * - NEVER uses third-party favicon CDNs (no Google, no DuckDuckGo CDN, etc.).
 * - Only requests icons from the site's own domain.
 * - Generates clean local SVG monograms as deterministic fallbacks.
 * - Remembers which direct URL succeeded, so the browser can reuse its cache.
 */

const STORAGE_CACHE_KEY = "nextab_favicons";
const faviconCache = new Map<string, string>();
const failedFaviconUrls = new Set<string>();
const shortcutIcons = new Map([
  // Official 512px icon from https://www.blackbox.ai/icon.png
  ["blackbox.ai", "./blackbox.png"],
  ["youtube.com", "https://www.youtube.com/s/desktop/f89a5dbe/img/favicon_144x144.png"],
  ["github.com", "https://github.com/fluidicon.png"],
  ["google.com", "https://www.google.com/images/branding/googleg/1x/googleg_standard_color_128dp.png"],
  ["wikipedia.org", "https://www.wikipedia.org/static/apple-touch/wikipedia.png"],
  ["reddit.com", "https://www.reddit.com/apple-touch-icon.png"],
  ["open.spotify.com", "https://www.spotify.com/apple-touch-icon.png"],
  ["spotify.com", "https://www.spotify.com/apple-touch-icon.png"],
]);

// Pre-load locally cached favicon origins
try {
  const stored = localStorage.getItem(STORAGE_CACHE_KEY);
  if (stored) {
    const parsed = JSON.parse(stored);
    for (const [domain, iconUrl] of Object.entries(parsed)) {
      if (typeof iconUrl === "string" && buildOriginFaviconSources(domain).includes(iconUrl)) {
        faviconCache.set(domain, iconUrl);
        if (faviconCache.size >= 300) break;
      }
    }
  }
} catch {}

function persistFaviconCache() {
  try {
    const obj: Record<string, string> = {};
    let count = 0;
    for (const [domain, url] of faviconCache.entries()) {
      if (count++ >= 300) break;
      obj[domain] = url;
    }
    localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(obj));
  } catch {}
}

export function getCleanDomain(rawUrlOrDomain: string): string {
  if (!rawUrlOrDomain) return "";
  const trimmed = rawUrlOrDomain.trim();
  try {
    const raw = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const host = new URL(raw).hostname.toLowerCase();
    return host.replace(/^www\./, "");
  } catch {
    return trimmed.toLowerCase().replace(/^www\./, "").split("/")[0].trim();
  }
}

/**
 * Generates an attractive, deterministic local SVG monogram without external network requests.
 */
export function fallbackMonogram(urlOrDomain: string, name?: string): string {
  let letter = "?";
  let hue = 210;

  try {
    const clean = getCleanDomain(urlOrDomain);
    const initialSource = name?.trim() || clean;
    if (initialSource) {
      letter = Array.from(initialSource)[0].toUpperCase()
        .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    }
    for (let i = 0; i < clean.length; i++) {
      hue = (hue * 31 + clean.charCodeAt(i)) % 360;
    }
  } catch {}

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="hsl(${hue},50%,36%)"/><text x="32" y="42" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" font-size="28" font-weight="600" fill="white">${letter}</text></svg>`;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function buildOriginFaviconSources(domain: string): string[] {
  const clean = getCleanDomain(domain);
  if (!clean) return [];

  // Only direct origin HTTPS favicon resources
  return [
    `https://${clean}/favicon.ico`,
    `https://www.${clean}/favicon.ico`,
  ];
}

/**
 * Loads a favicon for an image element using direct origin fetching or local monogram.
 */
export function loadFavicon(
  img: HTMLImageElement,
  websiteUrl: string,
  domain?: string,
  name?: string,
  size: "small" | "shortcut" = "small"
) {
  const clean = getCleanDomain(domain || websiteUrl);

  img.referrerPolicy = "no-referrer";
  const cachedUrl = faviconCache.get(clean);
  const sources = buildOriginFaviconSources(clean)
    .filter((url) => !failedFaviconUrls.has(url))
    .sort((a, b) => Number(b === cachedUrl) - Number(a === cachedUrl));
  // A previously cached 16px favicon must not outrank a larger shortcut icon.
  const preferred = size === "shortcut" && clean
    ? shortcutIcons.get(clean) ?? `https://${clean}/apple-touch-icon.png`
    : undefined;
  if (preferred && !failedFaviconUrls.has(preferred)) sources.unshift(preferred);
  let sourceIndex = 0;

  function tryNext() {
    const candidate = sources[sourceIndex++];
    if (!candidate) {
      img.onload = img.onerror = null;
      img.src = fallbackMonogram(clean, name);
      return;
    }

    let settled = false;
    const timer = window.setTimeout(failed, candidate === preferred ? 1500 : 3000);
    function failed() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      failedFaviconUrls.add(candidate);
      if (faviconCache.get(clean) === candidate) {
        faviconCache.delete(clean);
        persistFaviconCache();
      }
      tryNext();
    }

    img.onerror = failed;
    img.onload = () => {
      if (settled) return;
      if (!img.naturalWidth || !img.naturalHeight) return failed();
      if (candidate === preferred && Math.min(img.naturalWidth, img.naturalHeight) < 32) return failed();
      settled = true;
      clearTimeout(timer);
      img.onload = img.onerror = null;
      if (candidate !== preferred && faviconCache.get(clean) !== candidate) {
        if (faviconCache.size >= 300) {
          const oldest = faviconCache.keys().next().value;
          if (oldest) faviconCache.delete(oldest);
        }
        faviconCache.set(clean, candidate);
        persistFaviconCache();
      }
    };
    img.src = candidate;
  }

  tryNext();
}
