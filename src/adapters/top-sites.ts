const MAX_FREQUENT_SITES = 6;

interface TopSite {
  url?: string;
  title?: string;
  favicon?: string;
}

/** Keep the page URL inside the extension. Never fetch a top site's icon over the network. */
export function localSiteIcon(pageUrl: string, favicon?: string, endpoint?: string) {
  if (favicon?.startsWith("data:image/")) return favicon;
  if (!endpoint?.startsWith("chrome-extension://")) return;
  const icon = new URL(endpoint);
  icon.searchParams.set("pageUrl", pageUrl);
  icon.searchParams.set("size", "128");
  return icon.href;
}

/** Apply local display preferences without persisting the browser's list. */
export function selectTopSites(
  items: TopSite[],
  hidden: ReadonlySet<string>,
  order: readonly string[],
  blocked: (url: string) => boolean
) {
  const sites = new Map<string, { name: string; url: string; favicon?: string }>();
  for (const item of items) {
    if (!item?.url) continue;
    let url: URL;
    try { url = new URL(item.url); } catch { continue; }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
    const domain = url.hostname.replace(/^www\./, "");
    if (!domain || hidden.has(domain) || sites.has(domain) || blocked(url.href)) continue;
    sites.set(domain, { name: item.title?.trim() || domain, url: url.href, favicon: item.favicon });
    if (sites.size === MAX_FREQUENT_SITES) break;
  }
  const ordered = [];
  for (const domain of order) {
    const site = sites.get(domain);
    if (site) {
      ordered.push(site);
      sites.delete(domain);
    }
  }
  return [...ordered, ...sites.values()];
}
