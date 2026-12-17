export const options = {
  glitter: "Glitter on focus",
  suggestionGlow: "Faint glitter on suggestions",
  compactPicker: "Compact animal selector",
  glass: "Softer search glass",
  soften: "Dim animals behind search",
  floating: "Floating favourites",
  clean: "Hide shortcut buttons until hover",
  grid: "Fainter grid",
  mist: "Animal-coloured backdrop",
  switchFade: "Blend animal changes",
  idle: "Lower frame rate when idle",
  compact: "Compact Tweaks button",
  clock: "Show a clock",
};
export type Feature = keyof typeof options;
export const features = Object.keys(options) as Feature[];
export const modes = { original: "Original", glitter: "Glitter only", mix: "My mix" };
export type Mode = keyof typeof modes;
export const themes = { dark: "Dark", light: "Light", black: "Black" };
export type Theme = keyof typeof themes;
export type Settings = {
  mode: Mode;
  theme: Theme;
  strength: number;
  seconds: number;
  flags: Record<Feature, boolean>;
};
export function readSettings(raw: string | null): Settings {
  const result: Settings = {
    mode: "mix", theme: "dark", strength: 70, seconds: 5.1,
    flags: {
      glitter: true, suggestionGlow: true, compactPicker: true, glass: false, soften: true, floating: true, clean: true,
      grid: true, mist: true, switchFade: true, idle: true,
      compact: true, clock: false,
    },
  };
  if (!raw) return result;
  try {
    const saved = JSON.parse(raw);
    if (typeof saved?.mode === "string" && Object.hasOwn(modes, saved.mode)) result.mode = saved.mode;
    if (typeof saved?.theme === "string" && Object.hasOwn(themes, saved.theme)) result.theme = saved.theme;
    if (typeof saved?.strength === "number" && saved.strength >= 15 && saved.strength <= 95) result.strength = saved.strength;
    if (typeof saved?.seconds === "number" && saved.seconds >= 2.5 && saved.seconds <= 8) result.seconds = saved.seconds;
    // Preserve the classic row for people who turned off the former illustrations.
    if (typeof saved?.flags?.icons === "boolean") result.flags.compactPicker = saved.flags.icons;
    for (const key of features) {
      if (typeof saved?.flags?.[key] === "boolean") result.flags[key] = saved.flags[key];
    }
  } catch { /* Keep defaults for an unreadable entry. */ }
  return result;
}

export function enabled(settings: Settings, feature: Feature) {
  if (settings.mode === "mix") {
    return settings.flags[feature] && (feature !== "suggestionGlow" || settings.flags.glitter);
  }
  return settings.mode === "glitter" && (feature === "glitter" || feature === "suggestionGlow");
}
