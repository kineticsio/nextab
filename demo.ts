import "./liquid";
import { mountTweakPanel, type Control, type ControlKit } from "./panel";
import { ANIMAL_KEYS, ANIMALS, AnimalEngine, SHARED_CONTROLS, type AnimalKey, type KnobSpec, type Tuning } from "./src";
import { mountChoices, mountComposer } from "./ui";
import { mountFavourites } from "./favourites";
import { mountBookmarks } from "./bookmarks";
import { mountAppearance } from "./appearance";

const STORE = "ascii-animals:";

const params = new URLSearchParams(location.search);

const count = Number(params.get("count")) || undefined;
const isAnimal = (key: string | null): key is AnimalKey => key !== null && key in ANIMALS;

let saved: string | null = null;
try {
  saved = localStorage.getItem(STORE + "animal");
} catch {
  // Storage unavailable.
}

let animal: AnimalKey = isAnimal(params.get("animal"))
  ? (params.get("animal") as AnimalKey)
  : isAnimal(saved)
    ? saved
    : "butterflies";

const engine = new AnimalEngine(
  document.querySelector("canvas")!,
  { animal, count, theme: "dark" }
);

const storageKey = (key: AnimalKey) => `${STORE}tweaks:${key}`;

function controlsFor(key: AnimalKey) {
  const a = ANIMALS[key];
  const hidden = new Set<string>(a.hide ?? []);

  return (kit: ControlKit<Tuning>): [string, Control[]][] => {
    const build = (spec: KnobSpec): Control => {
      if ("toggle" in spec) {
        return kit.toggle(spec.key, spec.label, spec.hint);
      }

      const knob = kit.knob(
        spec.key,
        spec.label,
        spec.min,
        spec.max,
        spec.step,
        spec.hint
      );

      const when = spec.disabledWhen;
      return when
        ? { ...knob, disabled: () => Boolean(engine.tuning[when]) }
        : knob;
    };

    const keep = (specs: KnobSpec[]) =>
      specs.filter((s) => !hidden.has(s.key)).map(build);

    return [
      ["Movement", keep(SHARED_CONTROLS.movement)],
      ...a.controls.map(([title, specs]): [string, Control[]] => [
        title,
        specs.map(build)
      ]),
      ["Look", keep(SHARED_CONTROLS.look)]
    ];
  };
}

let appearance: ReturnType<typeof mountAppearance>;
function animalSettings() {
  return {
    storageKey: storageKey(animal),
    label: ANIMALS[animal].label,
    onChange: () => appearance?.tint(),
    snapshot: () => appearance.snapshot(),
    restore: (raw: string) => appearance.restore(raw),
  };
}
let tweaks = mountTweakPanel(
  engine,
  ANIMALS[animal].defaults,
  controlsFor(animal),
  animalSettings()
);

window.addEventListener("storage", (e) => {
  if (e.key === storageKey(animal)) location.reload();
});

mountChoices(
  document.querySelector<HTMLElement>(".choices")!,
  ANIMAL_KEYS.map((key) => ({
    value: key,
    label: ANIMALS[key].label,
    swatch: `rgb(${ANIMALS[key].swatch.join(",")})`
  })),
  animal,
  (value) => {
    appearance?.beforeSwitch();
    animal = value as AnimalKey;
    engine.setAnimal(animal);
    tweaks.destroy();

    tweaks = mountTweakPanel(
      engine,
      ANIMALS[animal].defaults,
      controlsFor(animal),
      animalSettings()
    );
    appearance?.attach();

    try {
      localStorage.setItem(STORE + "animal", animal);
    } catch {
      // Not remembered across visits.
    }
  }
);

mountComposer();
mountFavourites();
mountBookmarks();
appearance = mountAppearance(engine);
