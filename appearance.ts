import type { AnimalEngine } from "./src";
import { hueMatrix } from "./src/renderer";
import { mountShimmer } from "./shimmer";
import { enabled, features, modes, options, readSettings, themes, type Feature, type Mode, type Theme } from "./appearance-settings";

const KEY = "ascii-animals:appearance:v1";

export function mountAppearance(engine: AnimalEngine) {
  const root = document.documentElement;
  const background = document.querySelector<HTMLCanvasElement>("body > canvas")!;
  const shimmer = mountShimmer(document.querySelector<HTMLFormElement>(".composer")!);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let settings = readSettings(null);
  try { settings = readSettings(localStorage.getItem(KEY)); } catch { /* Use the selected defaults. */ }
  const active = (key: Feature) => enabled(settings, key);

  // One set of page preferences survives remounting each animal's tuning panel.
  const controls = document.createElement("section");
  controls.className = "appearance";
  controls.setAttribute("aria-label", "Appearance");
  const switches = (...keys: Feature[]) => keys.map(key =>
    `<label class="look-switch">${options[key]}<input type="checkbox" role="switch" data-feature="${key}"></label>`
  ).join("");
  const buttons = (choices: Record<string, string>, group: string) => Object.entries(choices).map(([key,label]) =>
    `<button type="button" data-${group}="${key}">${label}</button>`
  ).join("");
  controls.innerHTML = `
    <h3>Appearance</h3>
    <div class="look-buttons" role="group" aria-label="Appearance preset">${buttons(modes, "preset")}</div>
    <details open>
      <summary>Adjust appearance</summary>
      <div class="look-mix">
        ${switches("glitter")}
      </div>
      <div class="look-ranges">
        <label>Brightness <output id="shine-value"></output><input aria-label="Glitter brightness" type="range" min="15" max="95" step="5" id="shine"></label>
        <label>Glitter speed <output id="pace-value"></output><input aria-label="Glitter speed" type="range" min="0" max="55" step="1" id="pace">
          <span class="look-scale" aria-hidden="true"><span>Slower</span><span>Faster</span></span>
        </label>
      </div>
      <div class="look-mix">
        ${switches("suggestionGlow")}
        <h3>Search &amp; shortcuts</h3>
        ${switches("glass", "soften", "floating", "clean")}
        <h3>Background</h3>
        <div class="look-buttons" role="group" aria-label="Background theme">${buttons(themes, "look")}</div>
        ${switches("compactPicker", "grid", "mist", "switchFade", "idle")}
        <h3>Details</h3>
        ${switches("compact", "clock")}
      </div>
    </details>`;

  const strength = controls.querySelector<HTMLInputElement>("#shine")!;
  const speed = controls.querySelector<HTMLInputElement>("#pace")!;
  const glow = document.createElement("div");
  glow.className = "ambient";
  background.after(glow);
  const clock = document.createElement("time");
  clock.className = "p-clock";
  document.querySelector(".masthead")!.prepend(clock);
  let timer = 0;
  function updateTime() {
    clearTimeout(timer);
    if (!active("clock") || document.hidden) return;
    const now = new Date();
    clock.textContent = now.toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"});
    timer = window.setTimeout(updateTime, 60000 - (now.getTime() % 60000));
  }
  document.addEventListener("visibilitychange", updateTime);
  function tint() {
    const m = hueMatrix(engine.tuning.hueShift);
    const [r,g,b] = engine.animal.swatch;
    const rgb = [0,3,6].map(i => Math.min(255,Math.max(0,Math.round(m[i]*r + m[i+1]*g + m[i+2]*b))));
    const colour = "rgb(" + rgb.join(",") + ")";
    root.style.setProperty("--animal", colour);
    root.style.setProperty("--power", String(settings.strength/100));
    shimmer(active("glitter"), colour, settings.strength/100, settings.seconds, active("suggestionGlow"));
  }
  function ranges() {
    const loop = settings.seconds.toFixed(1);
    strength.value = String(settings.strength);
    speed.value = String(Math.round(80 - settings.seconds*10));
    controls.querySelector("#shine-value")!.textContent = settings.strength + "%";
    controls.querySelector("#pace-value")!.textContent = loop + " s per loop";
    strength.setAttribute("aria-valuetext", settings.strength + " percent");
    speed.setAttribute("aria-valuetext", loop + " seconds per loop");
    for (const input of [strength, speed]) {
      input.disabled = !active("glitter");
      input.style.setProperty("--fill", ((input.valueAsNumber - Number(input.min))*100 / (Number(input.max)-Number(input.min))) + "%");
    }
    tint();
  }
  let lastBackdrop = "";
  function render() {
    const look = settings.mode === "mix" ? settings.theme : "dark";
    root.dataset.theme = look === "light" ? "light" : "dark";
    root.dataset.look = look;
    for (const key of features) root.classList.toggle("with-" + key, active(key));
    controls.dataset.mode = settings.mode;
    for (const b of controls.querySelectorAll<HTMLButtonElement>("[data-preset]")) {
      b.setAttribute("aria-pressed", String(b.dataset.preset === settings.mode));
    }
    for (const b of controls.querySelectorAll<HTMLButtonElement>("[data-look]")) {
      b.setAttribute("aria-pressed", String(b.dataset.look === settings.theme));
    }
    for (const item of controls.querySelectorAll<HTMLInputElement>("[data-feature]")) {
      item.checked = settings.flags[item.dataset.feature as Feature];
      item.disabled = item.dataset.feature === "suggestionGlow" && !settings.flags.glitter;
    }
    const grid = active("grid") ? .42 : 1;
    const signature = look + "-" + grid;
    if (lastBackdrop !== signature) {
      engine.setBackdrop(look, grid);
      lastBackdrop = signature;
    }
    engine.lowPower = active("idle");
    updateTime();
    ranges();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* Keep working in this tab. */ }
  }
  controls.addEventListener("click", e => {
    if (!(e.target instanceof HTMLButtonElement)) return;
    const {preset, look} = e.target.dataset;
    if (preset) settings.mode = preset as Mode;
    if (look) settings.theme = look as Theme;
    render();
    save();
  });
  controls.addEventListener("input", e => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement)) return;
    if (el === speed || el === strength) {
      settings.strength = strength.valueAsNumber;
      settings.seconds = (80 - speed.valueAsNumber)/10;
      ranges();
    } else if (el.dataset.feature) {
      settings.flags[el.dataset.feature as Feature] = el.checked;
      render();
    }
    save();
  });
  window.addEventListener("storage", e => {
    if (e.key !== KEY) return;
    settings = readSettings(e.newValue);
    render();
  });
  function attach() {
    document.querySelector(".tweaks-body")!.prepend(controls);
    const opener = document.querySelector<HTMLButtonElement>(".tweaks-open")!;
    opener.title = "Tweaks";
    opener.setAttribute("aria-label", "Tweaks");
    tint();
  }
  attach();
  render();

  return {tint, attach,
  snapshot: () => JSON.stringify(settings),
  restore(raw: string) {
    settings = readSettings(raw);
    render();
    save();
  },
  beforeSwitch() {
    if (!active("switchFade") || reduced.matches) return;
    document.querySelector(".scene-fade")?.remove();
    const snapshot = document.createElement("canvas");
    snapshot.width = background.width;
    snapshot.height = background.height;
    snapshot.className = "scene-fade";
    snapshot.setAttribute("aria-hidden", "true");
    const ctx = snapshot.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(background, 0, 0);
    background.after(snapshot);
    const fade = snapshot.animate([{opacity:1}, {opacity:0}], {duration:460, easing:"ease-in-out",fill:"forwards"});
    fade.onfinish = () => snapshot.remove();
  }};
}
