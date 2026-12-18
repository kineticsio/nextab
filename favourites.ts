import { getBrowser } from "./src/adapters/browser";
import { localSiteIcon, selectTopSites } from "./src/adapters/top-sites";
import { fallbackMonogram, loadFavicon } from "./src/adapters/favicon";

const STORAGE_KEY = "ascii-animals:favourites";
const NAMES_KEY = "ascii-animals:favourite-names";
const HIDDEN_KEY = "ascii-animals:hidden-frequent";
const FREQUENT_ORDER_KEY = "ascii-animals:frequent-order";
const TILE_VISIBLE_KEY = "ascii-animals:tile-visible";

interface Site {
  name: string;
  url: string;
  favicon?: string;
}

const ADULT_DOMAINS = [
  "pornhub.com",
  "xvideos.com",
  "xnxx.com",
  "xhamster.com",
  "redtube.com",
  "youporn.com",
  "tube8.com",
  "spankbang.com",
  "chaturbate.com",
  "stripchat.com",
  "onlyfans.com",
  "xhamsterlive.com",
  "brazzers.com",
  "bangbros.com",
  "realitykings.com",
  "naughtyamerica.com",
  "adultfriendfinder.com",
  "rule34.xxx",
  "youjizz.com",
  "motherless.com",
  "xgroovy.com",
  "beeg.com",
  "tnaflix.com",
  "empflix.com",
  "eporner.com",
  "porn.com",
  "redgifs.com"
];

function readJSON<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`Could not save ${key}`, error);
  }
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function isAdultDomain(url: string): boolean {
  const hostname = hostnameOf(url);
  return ADULT_DOMAINS.some(
    domain => hostname === domain || hostname.endsWith(`.${domain}`)
  );
}

function iconFor({url, name, favicon}: Site, localOnly: boolean, endpoint?: string): HTMLImageElement {
  const icon = document.createElement("img");
  icon.alt = "";
  icon.loading = "lazy";
  if (localOnly) {
    const fallback = () => {
      icon.onerror = null;
      icon.src = fallbackMonogram(url, name);
    };
    const src = localSiteIcon(url, favicon, endpoint);
    if (src) {
      icon.onerror = fallback;
      icon.src = src;
    } else fallback();
  } else loadFavicon(icon, url, undefined, name, "shortcut");
  return icon;
}

function actionButton(
  label: string,
  title: string,
  className: string
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.title = title;
  button.setAttribute("aria-label", title);
  button.textContent = label;
  return button;
}

export function mountFavourites() {
  const browser = getBrowser();
  const container = document.createElement("div");
  container.className = "favourites-container";

  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "favourites-visibility-toggle";

  const section = document.createElement("section");
  section.className = "favourites glass";

  section.innerHTML = `
    <div class="favourites-header">
      <h2>Favourites</h2>
      <div class="favourites-actions">
        <button class="favourites-names" type="button">Hide Names</button>
        <button class="favourites-mode" type="button">Frequently Visited</button>
        <button class="favourites-add" type="button">+ Add</button>
      </div>
    </div>
    <div class="favourites-list"></div>
  `;

  container.append(toggleBtn, section);
  document.body.append(container);

  const EYE_ICON_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
  const EYE_OFF_ICON_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;

  let isTileVisible = readJSON<boolean>(TILE_VISIBLE_KEY, true);

  function updateTileVisibility() {
    if (isTileVisible) {
      container.classList.remove("tile-hidden");
      toggleBtn.innerHTML = EYE_ICON_SVG;
      toggleBtn.title = "Hide Favourites";
      toggleBtn.setAttribute("aria-label", "Hide Favourites");
      toggleBtn.setAttribute("aria-expanded", "true");
    } else {
      container.classList.add("tile-hidden");
      toggleBtn.innerHTML = EYE_OFF_ICON_SVG;
      toggleBtn.title = "Show Favourites";
      toggleBtn.setAttribute("aria-label", "Show Favourites");
      toggleBtn.setAttribute("aria-expanded", "false");
    }
  }

  toggleBtn.addEventListener("click", () => {
    isTileVisible = !isTileVisible;
    writeJSON(TILE_VISIBLE_KEY, isTileVisible);
    updateTileVisibility();
    refreshMode();
  });

  updateTileVisibility();

  let list = section.querySelector<HTMLDivElement>(".favourites-list")!;
  const heading = section.querySelector<HTMLHeadingElement>(".favourites-header h2")!;
  const namesButton = section.querySelector<HTMLButtonElement>(".favourites-names")!;
  const modeButton = section.querySelector<HTMLButtonElement>(".favourites-mode")!;
  const addButton = section.querySelector<HTMLButtonElement>(".favourites-add")!;

  let favourites = readJSON<Site[]>(STORAGE_KEY, []);
  let frequentlyVisited: Site[] = [];

  let frequentOrder = readJSON<string[]>(FREQUENT_ORDER_KEY, []);

  const hiddenDomains = new Set(
    readJSON<string[]>(HIDDEN_KEY, [])
  );

  let showNames = readJSON<boolean>(NAMES_KEY, true);

  let mode: "favourites" | "frequent" = "favourites";
  let refreshTimer = 0;

  const saveFavourites = () =>
    writeJSON(STORAGE_KEY, favourites);

  const saveHidden = () =>
    writeJSON(HIDDEN_KEY, [...hiddenDomains]);

  const saveFrequentOrder = () =>
    writeJSON(FREQUENT_ORDER_KEY, frequentOrder);


  const optional = browser?.runtime?.getManifest?.().optional_permissions ?? [];
  const supportsTopSites = optional.includes("topSites");
  const useIconEndpoint = optional.includes("favicon");
  const permissions = useIconEndpoint ? ["topSites", "favicon"] : ["topSites"];
  const endpoint = useIconEndpoint ? browser.runtime.getURL("/_favicon/") : undefined;
  modeButton.hidden = !supportsTopSites || !browser?.permissions?.request;
  let revision = 0;
  let message = "";
  async function loadFrequentlyVisited() {
    const request = ++revision;
    try {
      const items = useIconEndpoint
        ? await browser.topSites.get()
        : await browser.topSites.get({includeFavicon: true});
      if (request !== revision) return;
      frequentlyVisited = selectTopSites(items, hiddenDomains, frequentOrder, isAdultDomain);
      message = "No frequently visited websites found.";
    } catch {
      if (request !== revision) return;
      frequentlyVisited = [];
      message = "Couldn’t load frequently visited websites.";
    }
    render();
  }

  function refreshMode() {
    window.clearInterval(refreshTimer);
    revision++;
    if (mode === "frequent" && isTileVisible && !document.hidden) {
      message = "Loading frequently visited websites…";
      void loadFrequentlyVisited();
      refreshTimer = window.setInterval(loadFrequentlyVisited, 60_000);
      return;
    } else {
      frequentlyVisited = [];
    }
    render();
  }

  function renderEmpty(message: string) {
    const empty = document.createElement("p");
    empty.className = "favourites-empty";
    empty.textContent = message;
    list.append(empty);
  }

  function enableDragging(
    card: HTMLDivElement,
    index: number,
    sites: Site[],
    save: () => void
  ) {
    card.draggable = true;

    card.addEventListener("dragstart", event => {
      card.classList.add("is-dragging");
      event.dataTransfer?.setData("text/plain", String(index));
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
      }
    });

    card.addEventListener("dragend", () => {
      card.classList.remove("is-dragging");
      list.querySelectorAll(".favourite-item").forEach(item => {
        item.classList.remove("drag-over");
      });
    });

    card.addEventListener("dragover", event => {
      event.preventDefault();
      card.classList.add("drag-over");
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "move";
      }
    });

    card.addEventListener("dragleave", () => {
      card.classList.remove("drag-over");
    });

    card.addEventListener("drop", event => {
      event.preventDefault();
      card.classList.remove("drag-over");

      const from = Number(event.dataTransfer?.getData("text/plain"));
      const to = index;

      if (
        !Number.isInteger(from) ||
        from < 0 ||
        from >= sites.length ||
        from === to
      ) {
        return;
      }

      const [moved] = sites.splice(from, 1);
      sites.splice(to, 0, moved);

      save();
      render();
    });
  }

  let displayedMode = mode as "favourites" | "frequent";
  let retiring: HTMLElement | undefined;
  function render() {
    const switching = displayedMode !== mode;
    displayedMode = mode;
    retiring?.remove();
    retiring = undefined;
    if (!switching || document.hidden || !isTileVisible ||
        matchMedia("(prefers-reduced-motion: reduce)").matches || !list.animate) {
      populate();
      return;
    }

    // Keep the old icons in place until the new row is ready, even when widths differ.
    const old = list;
    const rect = old.getBoundingClientRect();
    const scroll = old.scrollLeft;
    const before = modeButton.getBoundingClientRect();
    list = document.createElement("div");
    list.className = "favourites-list";
    old.before(list);
    old.inert = true;
    old.style.cssText = `position:absolute;pointer-events:none;max-width:none;width:${rect.width}px;top:0;left:0`;
    retiring = old;
    populate();
    const moved = old.getBoundingClientRect();
    old.style.translate = `${rect.left-moved.left}px ${rect.top-moved.top}px`;
    old.scrollLeft = scroll;
    const after = modeButton.getBoundingClientRect();
    modeButton.animate([
      {transform:`translate(${before.left-after.left}px,${before.top-after.top}px) scale(.94)`},
      {transform:"scale(1.04)", offset:.68}, {transform:"none"}
    ], {duration:350, easing:"cubic-bezier(.2,.75,.25,1)"});

    const wave = (row: HTMLElement, incoming: boolean) => {
      const middle = (row.children.length - 1) / 2;
      const direction = mode === "frequent" ? 1 : -1;
      return Array.from(row.children, (tile, i) => {
        const distance = Math.abs(i-middle) / Math.max(1,middle);
        const drift = direction * (i-middle) * 3;
        const delay = incoming ? 95 + distance * 105 : (1-distance) * 42;
        const animation = tile.animate(incoming ? [
          {opacity:0, transform:`translate(${-drift}px,10px) scale(.42,.35)`},
          {opacity:1, transform:"translateY(-5px) scale(1.045,1.09)", offset:.46},
          {transform:"translateY(1.5px) scale(1.02,.965)", offset:.7},
          {transform:"translateY(-.6px) scale(.995,1.012)", offset:.87},
          {opacity:1, transform:"none"}
        ] : [
          {opacity:1, transform:"none"},
          {opacity:.8, transform:"translateY(2px) scale(1.03,.91)", offset:.35},
          {opacity:0, transform:`translate(${drift}px,-7px) scale(.48)`}
        ], {delay, duration:incoming ? 490 : 155, fill:incoming ? "backwards" : "both",
          easing:incoming ? "cubic-bezier(.2,.53,.4,1)" : "ease-in"});
        if (incoming) tile.querySelector("img")?.animate([
          {borderRadius:"50%",boxShadow:"inset 0 2px 4px #fff4, 0 0 0 1px var(--lit)"},
          {borderRadius:"44%",boxShadow:"inset 0 1px 2px #fff2, 0 0 0 5px transparent",offset:.62},
          {}
        ], {duration:480,delay,easing:"ease-out"});
        return animation.finished;
      });
    };
    void Promise.allSettled(wave(old,false)).then(() => {
      old.remove();
      if (retiring === old) retiring = undefined;
    });
    void Promise.allSettled(wave(list,true));
  }

  function populate() {
    list.replaceChildren();

    section.classList.toggle("hide-names", !showNames);

    namesButton.textContent = showNames
      ? "Hide Names"
      : "Show Names";

    heading.textContent =
      mode === "favourites"
        ? "Favourites"
        : "Frequently Visited";

    modeButton.textContent =
      mode === "favourites"
        ? "Frequently Visited"
        : "My Favourites";

    addButton.hidden = mode !== "favourites";

    const sites =
      mode === "favourites"
        ? favourites
        : frequentlyVisited;

    if (!sites.length) {
      renderEmpty(
        mode === "favourites"
          ? "No favourites yet. Click + Add to save a website shortcut."
          : message
      );

      return;
    }

    sites.forEach((site, index) => {
      const card = document.createElement("div");

      card.className = "favourite-item";
      card.dataset.domain = hostnameOf(site.url);

      const link = document.createElement("a");

      link.className = "favourite-link";
      link.href = site.url;
      link.title = site.name;
      link.draggable = false;

      link.append(iconFor(site, mode === "frequent", endpoint));

      const label = document.createElement("span");
      label.textContent = site.name;

      link.append(label);
      card.append(link);

      const actions = document.createElement("div");
      actions.className = "favourite-item-actions";

      if (mode === "frequent") {
        const alreadySaved = favourites.some(
          saved =>
            hostnameOf(saved.url) === hostnameOf(site.url)
        );

        const add = actionButton(
          alreadySaved ? "✓" : "+",
          alreadySaved
            ? "Already in favourites"
            : "Add to favourites",
          "favourite-add"
        );

        add.disabled = alreadySaved;

        add.addEventListener("click", () => {
          if (
            favourites.some(
              saved =>
                hostnameOf(saved.url) === hostnameOf(site.url)
            )
          ) {
            return;
          }

          favourites.push({
            name: site.name,
            url: site.url
          });

          saveFavourites();
          render();
        });

        actions.append(add);

        const hide = actionButton(
          "×",
          "Hide this website from Frequently Visited",
          "favourite-remove"
        );

        hide.addEventListener("click", () => {
          const domain = hostnameOf(site.url);

          hiddenDomains.add(domain);
          saveHidden();

          frequentlyVisited = frequentlyVisited.filter(
            entry => hostnameOf(entry.url) !== domain
          );

          frequentOrder = frequentOrder.filter(
            entry => entry !== domain
          );

          saveFrequentOrder();
          render();
        });

        actions.append(hide);

        enableDragging(
          card,
          index,
          frequentlyVisited,
          () => {
            frequentOrder = frequentlyVisited.map(
              entry => hostnameOf(entry.url)
            );

            saveFrequentOrder();
          }
        );

      } else {
        const remove = actionButton(
          "×",
          "Remove from Favourites",
          "favourite-remove"
        );

        remove.addEventListener("click", () => {
          favourites.splice(index, 1);
          saveFavourites();
          render();
        });

        actions.append(remove);

        enableDragging(
          card,
          index,
          favourites,
          saveFavourites
        );
      }

      card.append(actions);
      list.append(card);
    });
  }

  namesButton.addEventListener("click", () => {
    showNames = !showNames;
    writeJSON(NAMES_KEY, showNames);
    render();
  });

  document.addEventListener("visibilitychange", () => {
    if (mode === "frequent") refreshMode();
  });

  function returnToFavourites() {
    mode = "favourites";
    refreshMode();
  }

  browser?.permissions?.onRemoved?.addListener((change: {permissions?: string[]}) => {
    if (change.permissions?.some(p => permissions.includes(p))) returnToFavourites();
  });

  modeButton.addEventListener("click", async () => {
    if (mode === "frequent") return returnToFavourites();
    modeButton.disabled = true;
    try {
      const granted = await browser.permissions.request({ permissions });
      if (!granted || !browser.topSites?.get) return;
      mode = "frequent";
      refreshMode();
    } catch {
      returnToFavourites();
    } finally {
      modeButton.disabled = false;
    }
  });

  const dialog = document.createElement("dialog");
  dialog.className = "add-favourite";
  dialog.setAttribute("aria-labelledby", "add-favourite-title");
  dialog.innerHTML = `
    <form>
      <h2 id="add-favourite-title">Add favourite</h2>
      <label>Website name<input name="title" required maxlength="80" autofocus></label>
      <label>Website address<input name="address" required inputmode="url" placeholder="example.com" autocapitalize="none" spellcheck="false"></label>
      <p role="alert"></p>
      <footer><button type="button">Cancel</button><button type="submit">Save</button></footer>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form")!;
  const error = dialog.querySelector("p")!;
  dialog.querySelector("button")!.addEventListener("click", () => dialog.close());
  addButton.addEventListener("click", () => {
    form.reset();
    error.textContent = "";
    dialog.showModal();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    const name = String(data.get("title")).trim();
    let url = String(data.get("address")).trim();
    if (!name || !url) {
      error.textContent = "Enter a name and website address.";
      return;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https?:\/\//i.test(url) && !/^[\w.-]+:\d+(?:\/|$)/.test(url)) {
      error.textContent = "Use an HTTP or HTTPS address.";
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }

    try {
      const parsed = new URL(url);
      if (parsed.username || parsed.password) throw new Error("Credentials in URL");

      if (isAdultDomain(parsed.href)) {
        error.textContent = "This domain is blocked by the local adult-domain filter.";
        return;
      }

      if (
        favourites.some(
          saved => hostnameOf(saved.url) === hostnameOf(parsed.href)
        )
      ) {
        error.textContent = "This website is already in Favourites.";
        return;
      }

      favourites.push({
        name: name.trim(),
        url: parsed.href
      });

      saveFavourites();
      render();
      dialog.close();
    } catch {
      error.textContent = "Please enter a valid website address.";
    }
  });

  render();
}
