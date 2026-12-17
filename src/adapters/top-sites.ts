interface TopSite {
  url?: string;
  title?: string;
}

/** Apply local display preferences without persisting the browser's list. */
export function selectTopSites(
  items: TopSite[],
  hidden: ReadonlySet<string>,
  order: readonly string[],
  blocked: (url: string) => boolean
) {
  const sites = new Map<string, { name: string; url: string }>();
  for (const item of items) {
    if (!item?.url) continue;
    let url: URL;
    try { url = new URL(item.url); } catch { continue; }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
    const domain = url.hostname.replace(/^www\./, "");
    if (!domain || hidden.has(domain) || sites.has(domain) || blocked(url.href)) continue;
    sites.set(domain, { name: item.title?.trim() || domain, url: url.href });
    if (sites.size === 20) break;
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
