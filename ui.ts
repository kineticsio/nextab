/**
 * Page chrome shared by every scene: glass segmented choices and the chat composer.
 */

import { findMatchingWebsites, parseExplicitUrl, inferWebsiteSuggestion } from "./websites";
import { addBookmarkListener, getBookmarksTree, type BookmarkNode } from "./src/adapters/bookmarks";
import { loadFavicon } from "./src/adapters/favicon";
import { fetchAutocompleteSuggestions } from "./src/adapters/search";

interface BookmarkedSite {
  title: string;
  url: string;
  domain: string;
}

type WebsiteSuggestionItem =
  | {
      type: "website";
      title: string;
      url: string;
      domain: string;
      badgeText: string;
      badgeClass: "website" | "url";
    }
  | {
      type: "bookmark";
      title: string;
      url: string;
      domain: string;
      badgeText: string;
      badgeClass: "bookmark";
    };

type AutocompleteItem =
  | WebsiteSuggestionItem
  | {
      type: "search";
      query: string;
    };

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    return (u.hostname.toLowerCase().replace(/^www\./, "") + u.pathname.replace(/\/$/, "")).toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

// STRICT PRIVACY: Only bookmarks are used for website suggestions.
// Never use topSites, history, or recently visited sites.
let bookmarkedSites: BookmarkedSite[] = [];

async function refreshBookmarkedSites() {
  try {
    const tree = await getBookmarksTree();
    const sitesMap = new Map<string, BookmarkedSite>();

    function collect(nodes: BookmarkNode[]) {
      if (!Array.isArray(nodes)) return;
      for (const node of nodes) {
        if (node?.url && /^https?:\/\//i.test(node.url)) {
          const domain = extractDomain(node.url);
          const key = normalizeUrl(node.url);
          if (!sitesMap.has(key)) {
            sitesMap.set(key, {
              title: (node.title || domain).trim(),
              url: node.url,
              domain,
            });
          }
        }
        if (node?.children) collect(node.children);
      }
    }

    collect(tree);
    bookmarkedSites = Array.from(sitesMap.values());
  } catch {
    bookmarkedSites = [];
  }
}

function matchBookmarks(query: string, maxResults = 2): BookmarkedSite[] {
  const q = query.trim().toLowerCase();
  // Require at least 2 characters to match a bookmark so single letters don't overwhelm search
  if (!q || q.length < 2) return [];

  const exactDomainMatches: BookmarkedSite[] = [];
  const prefixDomainMatches: BookmarkedSite[] = [];
  const prefixTitleMatches: BookmarkedSite[] = [];
  const seenKeys = new Set<string>();

  for (const site of bookmarkedSites) {
    const d = site.domain.toLowerCase();
    const t = site.title.toLowerCase();
    const key = normalizeUrl(site.url);

    if (seenKeys.has(key)) continue;

    const domainWithoutTld = d.replace(/\.[a-z]+$/i, "");
    if (d === q || domainWithoutTld === q || d === "www." + q) {
      exactDomainMatches.push(site);
      seenKeys.add(key);
    } else if (d.startsWith(q) || d.startsWith("www." + q)) {
      prefixDomainMatches.push(site);
      seenKeys.add(key);
    } else if (t.startsWith(q)) {
      prefixTitleMatches.push(site);
      seenKeys.add(key);
    }
  }

  return [...exactDomainMatches, ...prefixDomainMatches, ...prefixTitleMatches].slice(0, maxResults);
}

export function mountComposer() {
  const form = document.querySelector<HTMLFormElement>(".composer");
  if (!form || form.dataset.mounted === "true") return;
  form.dataset.mounted = "true";

  const textareaEl = form.querySelector<HTMLTextAreaElement>("textarea");
  if (!textareaEl) return;
  const input: HTMLTextAreaElement = textareaEl;

  // The send button is optional because the current design has no send button.
  const send = form.querySelector<HTMLButtonElement>("button.send");

  // Create suggestions dropdown immediately underneath composer
  const suggestionsList = document.createElement("ul");
  suggestionsList.className = "composer-suggestions";
  suggestionsList.id = "search-suggestions";
  suggestionsList.setAttribute("role", "listbox");
  suggestionsList.setAttribute("aria-label", "Search suggestions");
  form.append(suggestionsList);

  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", "search-suggestions");

  let suggestions: AutocompleteItem[] = [];
  let currentWebsiteMatches: WebsiteSuggestionItem[] = [];
  let selectedIndex = -1;
  let abortController: AbortController | null = null;
  let debounceTimer = 0;
  let isFocusMode = false;
  let lastTypedQuery = "";

  // Initial load of bookmarks (strictly bookmarks, no topSites)
  refreshBookmarkedSites();
  addBookmarkListener(refreshBookmarkedSites);

  function fit() {
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;

    input.style.overflowY =
      input.scrollHeight > input.clientHeight + 1 ? "auto" : "hidden";

    if (send) {
      send.disabled = input.value.trim() === "";
    }
  }

  function enterFocusMode() {
    if (!isFocusMode) {
      isFocusMode = true;
      document.body.classList.add("focus-mode");
    }
  }

  function exitFocusMode() {
    if (isFocusMode) {
      isFocusMode = false;
      document.body.classList.remove("focus-mode");
    }
    closeSuggestions();
  }

  function closeSuggestions() {
    cancelPendingAutocomplete();
    suggestions = [];
    currentWebsiteMatches = [];
    selectedIndex = -1;
    suggestionsList.classList.remove("open");
    suggestionsList.replaceChildren();
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  function navigateTo(url: string) {
    exitFocusMode();
    window.location.href = url;
  }

  function submitSearch(query: string) {
    const text = query.trim();
    if (!text) return;

    exitFocusMode();
    input.value = text;
    fit();

    // Brave Search is strictly maintained as the actual search engine
    window.location.href =
      "https://search.brave.com/search?q=" + encodeURIComponent(text);
  }

  function selectItem(item: AutocompleteItem) {
    if (item.type === "website" || item.type === "bookmark") {
      navigateTo(item.url);
    } else {
      submitSearch(item.query);
    }
  }

  function updateSelection(index: number) {
    if (suggestions.length === 0) return;

    if (index < 0) {
      selectedIndex = suggestions.length - 1;
    } else if (index >= suggestions.length) {
      selectedIndex = 0;
    } else {
      selectedIndex = index;
    }

    const items = suggestionsList.querySelectorAll<HTMLLIElement>(".suggestion-item");
    items.forEach((item, i) => {
      const isSelected = i === selectedIndex;
      item.classList.toggle("selected", isSelected);
      item.setAttribute("aria-selected", String(isSelected));
      if (isSelected) {
        item.scrollIntoView({ block: "nearest" });
        input.setAttribute("aria-activedescendant", item.id);
        const sel = suggestions[i];
        if (sel.type === "website") {
          input.value = sel.domain;
        } else if (sel.type === "bookmark") {
          input.value = sel.title;
        } else {
          input.value = sel.query;
        }
      }
    });

    if (selectedIndex === -1) {
      input.removeAttribute("aria-activedescendant");
      input.value = lastTypedQuery;
    }
  }

  function renderSuggestions() {
    suggestionsList.replaceChildren();

    if (suggestions.length === 0) {
      suggestionsList.classList.remove("open");
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      return;
    }

    suggestions.forEach((item, i) => {
      const li = document.createElement("li");
      li.className = `suggestion-item ${item.type}-match`;
      li.id = `suggestion-item-${i}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");

      if (item.type === "website" || item.type === "bookmark") {
        const faviconImg = document.createElement("img");
        faviconImg.className = "suggestion-favicon";
        faviconImg.width = 22;
        faviconImg.height = 22;
        faviconImg.alt = "";
        loadFavicon(faviconImg, item.url, item.domain, item.title);

        // Content: Title and Domain
        const content = document.createElement("div");
        content.className = "suggestion-content";

        const titleSpan = document.createElement("span");
        titleSpan.className = "suggestion-title";
        titleSpan.textContent = item.title;

        const urlSpan = document.createElement("span");
        urlSpan.className = "suggestion-url";
        urlSpan.textContent = item.domain;

        content.append(titleSpan, urlSpan);

        // Clean Badge
        const badgeSpan = document.createElement("span");
        badgeSpan.className = `suggestion-badge ${item.badgeClass}`;
        badgeSpan.textContent = item.badgeText;

        li.append(faviconImg, content, badgeSpan);
      } else {
        // Search SVG icon
        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        icon.setAttribute("class", "suggestion-icon");
        icon.setAttribute("width", "16");
        icon.setAttribute("height", "16");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("fill", "none");
        icon.setAttribute("stroke", "currentColor");
        icon.setAttribute("stroke-width", "2");
        icon.setAttribute("stroke-linecap", "round");
        icon.setAttribute("stroke-linejoin", "round");
        icon.setAttribute("aria-hidden", "true");

        const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        circle.setAttribute("cx", "10.5");
        circle.setAttribute("cy", "10.5");
        circle.setAttribute("r", "6.5");

        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", "m15.5 15.5 5 5");

        icon.append(circle, path);

        // Content: Query text (SAFE: using textContent, never innerHTML)
        const content = document.createElement("div");
        content.className = "suggestion-content";

        const titleSpan = document.createElement("span");
        titleSpan.className = "suggestion-title";
        titleSpan.textContent = item.query;

        content.append(titleSpan);
        li.append(icon, content);
      }

      // Hover interaction: highlight hovered item
      li.addEventListener("pointerenter", () => {
        selectedIndex = i;
        const allItems = suggestionsList.querySelectorAll<HTMLLIElement>(".suggestion-item");
        allItems.forEach((el, idx) => {
          const isSelected = idx === i;
          el.classList.toggle("selected", isSelected);
          el.setAttribute("aria-selected", String(isSelected));
        });
        input.setAttribute("aria-activedescendant", li.id);
      });

      // Mouse click selection
      li.addEventListener("pointerdown", (e) => {
        // Prevent textarea from blurring before click completes
        e.preventDefault();
      });

      li.addEventListener("click", (e) => {
        e.preventDefault();
        selectItem(item);
      });

      suggestionsList.append(li);
    });

    suggestionsList.classList.add("open");
    input.setAttribute("aria-expanded", "true");
  }

  function getWebsiteMatches(trimmed: string): WebsiteSuggestionItem[] {
    if (!trimmed) return [];
    const websiteItems: WebsiteSuggestionItem[] = [];
    const seenKeys = new Set<string>();

    // A. Explicit URL check (e.g. "github.com", "example.com/test", "https://...")
    const explicitUrl = parseExplicitUrl(trimmed);
    if (explicitUrl) {
      const key = normalizeUrl(explicitUrl.url);
      seenKeys.add(key);
      seenKeys.add(explicitUrl.domain);
      websiteItems.push({
        type: "website",
        title: explicitUrl.domain,
        url: explicitUrl.url,
        domain: explicitUrl.domain,
        badgeText: "Go to website",
        badgeClass: "url",
      });
    }

    // B. Check user bookmarks (strictly bookmarks, max 2)
    const matchedBookmarks = matchBookmarks(trimmed, 2);
    for (const b of matchedBookmarks) {
      const key = normalizeUrl(b.url);
      if (!seenKeys.has(key) && !seenKeys.has(b.domain)) {
        seenKeys.add(key);
        seenKeys.add(b.domain);
        websiteItems.push({
          type: "bookmark",
          title: b.title,
          url: b.url,
          domain: b.domain,
          badgeText: "Bookmark",
          badgeClass: "bookmark",
        });
      }
    }

    // C. Universal Website Recognition from partial words across the internet
    // Recognises "ins" -> Instagram, "met" -> Meta, "wh" -> WhatsApp, "myn" -> Myntra, etc.
    const matchedServices = findMatchingWebsites(trimmed, 2);
    for (const service of matchedServices) {
      const key = normalizeUrl(service.url);
      const domainLower = service.domain.toLowerCase();
      if (!seenKeys.has(key) && !seenKeys.has(domainLower)) {
        seenKeys.add(key);
        seenKeys.add(domainLower);
        websiteItems.push({
          type: "website",
          title: service.name,
          url: service.url,
          domain: service.domain,
          badgeText: "Go to website",
          badgeClass: "website",
        });
      }
    }

    // D. Dynamic Universal Fallback (if no explicit URL, bookmark, or static registry matched):
    // If user types a single brand/company word (length >= 3, no spaces, not a stop word),
    // predict it as a direct website navigation item.
    if (websiteItems.length === 0 && !trimmed.includes(" ") && trimmed.length >= 3) {
      const inferred = inferWebsiteSuggestion(trimmed);
      if (inferred) {
        const key = normalizeUrl(inferred.url);
        const domainLower = inferred.domain.toLowerCase();
        if (!seenKeys.has(key) && !seenKeys.has(domainLower)) {
          seenKeys.add(key);
          seenKeys.add(domainLower);
          websiteItems.push({
            type: "website",
            title: inferred.name,
            url: inferred.url,
            domain: inferred.domain,
            badgeText: "Go to website",
            badgeClass: "website",
          });
        }
      }
    }

    return websiteItems.slice(0, 2);
  }

  function cancelPendingAutocomplete() {
    clearTimeout(debounceTimer);
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
  }

  async function fetchSearchSuggestions(query: string) {
    const trimmed = query.trim();
    if (!trimmed || document.hidden || trimmed !== input.value.trim()) return;

    if (abortController) {
      abortController.abort();
    }
    abortController = new AbortController();
    const signal = abortController.signal;

    try {
      const searchStrings = await fetchAutocompleteSuggestions(trimmed, { signal });
      if (signal.aborted || document.hidden || trimmed !== input.value.trim()) return;
      let finalWebsiteItems = [...currentWebsiteMatches];

      // E. Dynamic Universal Discovery from DuckDuckGo top suggestion:
      // If still NO website match was found (e.g. user typed a partial prefix like 'ixi' or 'skys'
      // for a brand not in the static registry), inspect the top search suggestion!
      if (finalWebsiteItems.length === 0 && searchStrings.length > 0) {
        const topSuggestion = searchStrings[0].trim().toLowerCase();
        if (
          topSuggestion.startsWith(trimmed.toLowerCase()) &&
          !topSuggestion.includes(" ") &&
          topSuggestion.length >= 3 &&
          topSuggestion.length <= 25
        ) {
          const inferredFromDDG = inferWebsiteSuggestion(topSuggestion);
          if (inferredFromDDG) {
            finalWebsiteItems = [{
              type: "website",
              title: inferredFromDDG.name,
              url: inferredFromDDG.url,
              domain: inferredFromDDG.domain,
              badgeText: "Go to website",
              badgeClass: "website",
            }];
            currentWebsiteMatches = finalWebsiteItems;
          }
        }
      }

      const searchItems: AutocompleteItem[] = searchStrings
        .filter((s) => {
          const lower = s.toLowerCase().trim();
          for (const w of finalWebsiteItems) {
            const domainBase = w.domain.toLowerCase().replace(/\.[a-z]+$/i, "");
            if (
              w.domain.toLowerCase() === lower ||
              w.title.toLowerCase() === lower ||
              domainBase === lower
            ) {
              return false;
            }
          }
          return true;
        })
        .slice(0, 6)
        .map((s) => ({
          type: "search",
          query: s,
        }));

      suggestions = [...finalWebsiteItems, ...searchItems];
      selectedIndex = -1;
      renderSuggestions();
    } catch {
      if (signal.aborted) return;
      if (currentWebsiteMatches.length > 0) {
        suggestions = [...currentWebsiteMatches];
        renderSuggestions();
      } else {
        closeSuggestions();
      }
    }
  }

  function handleInput() {
    fit();
    lastTypedQuery = input.value;
    const val = input.value.trim();
    if (val) enterFocusMode();

    cancelPendingAutocomplete();
    currentWebsiteMatches = val ? getWebsiteMatches(val) : [];
    suggestions = [...currentWebsiteMatches];
    selectedIndex = -1;
    input.removeAttribute("aria-activedescendant");
    renderSuggestions();
    if (!val) return;

    debounceTimer = window.setTimeout(() => fetchSearchSuggestions(val), 60);
  }

  input.addEventListener("input", handleInput);

  // Initialise composer
  fit();

  if (matchMedia("(hover: hover) and (pointer: fine)").matches) {
    input.focus({ preventScroll: true });
  }

  input.addEventListener("focus", () => {
    enterFocusMode();
    refreshBookmarkedSites();
    const val = input.value.trim();
    if (val) {
      handleInput();
    }
  });

  form.addEventListener("click", (event) => {
    if (event.composedPath().includes(suggestionsList)) return;
    input.focus({ preventScroll: true });
    enterFocusMode();
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      exitFocusMode();
      input.value = lastTypedQuery;
      input.blur();
      return;
    }

    const isOpen = suggestionsList.classList.contains("open") && suggestions.length > 0;

    if (isOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        updateSelection(selectedIndex + 1);
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        updateSelection(selectedIndex - 1);
        return;
      }

      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
          selectItem(suggestions[selectedIndex]);
        } else {
          // If no item is selected, always perform a Brave search for the typed text
          submitSearch(input.value);
        }
        return;
      }
    } else {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        submitSearch(input.value);
        return;
      }
    }
  });

  input.addEventListener("blur", () => {
    cancelPendingAutocomplete();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      closeSuggestions();
    }
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
      selectItem(suggestions[selectedIndex]);
    } else {
      submitSearch(input.value);
    }
  });

  // Clicking outside exits focus mode without prematurely interrupting clicks inside form or suggestions
  document.addEventListener("pointerdown", (e) => {
    const target = e.target as Node | null;
    if (target && !form.contains(target) && !(target instanceof Element && target.closest(".appearance"))) {
      exitFocusMode();
    }
  });
}

export interface Choice {
  value: string;
  label: string;
  swatch?: string;
}

export function mountChoices(
  host: HTMLElement,
  choices: Choice[],
  current: string,
  onPick: (value: string) => void
) {
  if (host.dataset.mounted === "true") return;
  host.dataset.mounted = "true";

  const topBar = host.closest<HTMLElement>(".top-bar") || host.parentElement;
  let trigger = topBar?.querySelector<HTMLButtonElement>(".choices-trigger");
  if (topBar && !trigger) {
    trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "choices-trigger";
    trigger.setAttribute("aria-label", "Animal selector");
    trigger.setAttribute("aria-expanded", "false");
    trigger.title = "Animal selector";
    topBar.prepend(trigger);
  }

  let selectedButton: HTMLButtonElement | null = null;
  let isOpen = false;
  let closeTimer: number | null = null;
  const pin = topBar?.querySelector<HTMLButtonElement>(".animal-pin");
  const previous = topBar?.querySelector<HTMLButtonElement>(".choices-nav.previous");
  const following = topBar?.querySelector<HTMLButtonElement>(".choices-nav.next");
  const pinKey = "nextab:animal-bar-expanded";
  let pinned = !!pin;
  if (pin) {
    try { pinned = localStorage.getItem(pinKey) !== "0"; } catch { /* Keep visible if storage is unavailable. */ }
  }

  function syncPin() {
    if (!pin) return;
    pin.setAttribute("aria-pressed", String(pinned));
    pin.title = pinned ? "Unpin and hide animal selector" : "Pin animal selector";
    pin.setAttribute("aria-label", pin.title);
  }

  function openSelector() {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    if (!isOpen) {
      isOpen = true;
      host.inert = false;
      topBar?.classList.add("open");
      trigger?.setAttribute("aria-expanded", "true");
      place();
    }
  }

  function scheduleCloseSelector(delay = 250) {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
    }
    closeTimer = window.setTimeout(() => {
      closeSelector();
      closeTimer = null;
    }, delay);
  }

  function closeSelector() {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    if (pinned) return;
    isOpen = false;
    host.inert = true;
    topBar?.classList.remove("open");
    trigger?.setAttribute("aria-expanded", "false");
  }

  pin?.addEventListener("click", () => {
    pinned = !pinned;
    try { localStorage.setItem(pinKey, pinned ? "1" : "0"); } catch { /* This tab only. */ }
    syncPin();
    if (pinned) openSelector();
    else {
      trigger?.focus({ preventScroll: true });
      closeSelector();
    }
  });

  if (topBar) {
    topBar.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "touch") openSelector();
    });

    topBar.addEventListener("pointerleave", () => {
      // Keyboard focus keeps the selector available. A mouse click must
      // not leave the picker stuck on screen after the pointer moves away.
      if (!topBar.querySelector(":focus-visible")) scheduleCloseSelector(250);
    });

    topBar.addEventListener("focusin", () => {
      openSelector();
    });

    topBar.addEventListener("focusout", (e) => {
      const nextTarget = e.relatedTarget as Node | null;
      if (!topBar.contains(nextTarget)) {
        scheduleCloseSelector(150);
      }
    });

    topBar.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen && !pinned) {
        e.preventDefault();
        trigger?.focus();
        closeSelector();
      }
    });
  }

  if (trigger) {
    trigger.addEventListener("click", (e) => {
      e.preventDefault();
      openSelector();
    });

    trigger.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        openSelector();
        selectedButton?.focus();
      }
    });
  }

  document.addEventListener("pointerdown", (e) => {
    const target = e.target as Node | null;
    if (isOpen && topBar && target && !topBar.contains(target)) {
      closeSelector();
    }
  });

  const thumb = document.createElement("span");
  thumb.className = "thumb";
  thumb.setAttribute("aria-hidden", "true");
  host.append(thumb);

  const buttons = choices.map((c) => {
    const b = document.createElement("button");

    b.type = "button";
    b.setAttribute("role", "radio");
    b.dataset.value = c.value;

    if (c.swatch) {
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.setAttribute("aria-hidden", "true");
      b.style.setProperty("--swatch", c.swatch);
      b.append(dot);
    }
    const label = document.createElement("span");
    if (pin) {
      label.textContent = c.label;
    } else {
      // The separate comparison page supplies formatted letter prefixes.
      label.innerHTML = c.label;
    }
    b.append(label);

    b.addEventListener("click", () => select(c.value, true));

    host.append(b);
    return b;
  });

  // Determine overflow from the available width, regardless of the animal count.
  function updateNavigation() {
    if (!previous || !following) return;
    const end = host.scrollWidth - host.clientWidth;
    previous.hidden = following.hidden = end <= 1;
    previous.disabled = host.scrollLeft <= 1;
    following.disabled = host.scrollLeft >= end - 1;
  }

  if (previous && following) {
    const page = (forward: boolean) => {
      // Bring the first clipped name fully into view, regardless of its length.
      const left = host.scrollLeft, right = left + host.clientWidth;
      const next = forward
        ? buttons.find(b => b.offsetLeft + b.offsetWidth > right + 1)
        : [...buttons].reverse().find(b => b.offsetLeft < left - 1);
      const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
      if (next) next.scrollIntoView({block:"nearest", inline:forward ? "start" : "end", behavior});
      else host.scrollTo({left:forward ? host.scrollWidth : 0, behavior});
    };
    previous.addEventListener("click", () => page(false));
    following.addEventListener("click", () => page(true));
    host.addEventListener("scroll", updateNavigation, { passive: true });
    host.addEventListener("wheel", e => {
      if (e.ctrlKey || e.shiftKey || e.deltaX || !e.deltaY || previous.hidden) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? host.clientWidth : 1;
      host.scrollLeft += e.deltaY * unit;
      e.preventDefault();
    }, {passive:false});
  }

  function place() {
    if (!selectedButton) {
      selectedButton = buttons.find(
        (x) => x.getAttribute("aria-checked") === "true"
      ) ?? null;
    }

    if (!selectedButton) return;

    thumb.style.translate = `${selectedButton.offsetLeft}px 0`;
    thumb.style.width = `${selectedButton.offsetWidth}px`;
    selectedButton.scrollIntoView({block:"nearest", inline:"nearest"});
    if (previous && following) {
      for (const button of buttons) {
        const label = button.lastElementChild!;
        if (label.scrollWidth > label.clientWidth) button.title = label.textContent ?? "";
        else button.removeAttribute("title");
      }
      updateNavigation();
    }
  }

  function select(value: string, pick: boolean) {
    for (const b of buttons) {
      const on = b.dataset.value === value;

      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;

      if (on) selectedButton = b;
    }

    place();

    if (pick) {
      onPick(value);
      const isTouch = !window.matchMedia("(hover: hover) and (pointer: fine)").matches;
      if (isTouch) {
        scheduleCloseSelector(400);
      }
    }
  }

  host.addEventListener("keydown", (e) => {
    const at = buttons.indexOf(
      document.activeElement as HTMLButtonElement
    );

    if (at < 0 || !["ArrowRight","ArrowLeft","Home","End"].includes(e.key)) return;

    e.preventDefault();

    const next = buttons[e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 :
      (at + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length];

    next.focus();
    select(next.dataset.value!, true);
  });

  select(current, false);
  syncPin();
  if (pinned) openSelector();
  else if (pin) host.inert = true;

  document.fonts?.ready.then(place);
  window.addEventListener("resize", place);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(place).observe(host);
}
