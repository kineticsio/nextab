import assert from "node:assert/strict";
import test from "node:test";
import { enabled, features, readSettings } from "../appearance-settings.ts";
import { perimeter } from "../shimmer.ts";

test("default appearance and per-feature preferences survive switching presets", () => {
  const current = readSettings(null);
  assert.equal(current.mode, "mix");
  assert.equal(current.strength, 70);
  assert.equal(current.seconds, 5.1);
  assert.equal(current.flags.glass, false);
  assert.equal(current.flags.clock, false);
  current.theme = "light";
  current.flags.grid = false;
  current.mode = "original";
  assert(!features.some(f => enabled(current, f)));
  current.mode = "glitter";
  assert.deepEqual(features.filter(f => enabled(current, f)), ["glitter","suggestionGlow"]);
  const loaded = readSettings(JSON.stringify(current));
  loaded.mode = "mix";
  assert.equal(loaded.theme, "light");
  assert(!enabled(loaded,"grid"));
  assert(enabled(loaded,"compactPicker"));
  loaded.flags.glitter = false;
  assert(!enabled(loaded, "suggestionGlow"));
  loaded.flags.glitter = true;
  assert(enabled(loaded, "suggestionGlow"));
  loaded.flags.suggestionGlow = false;
  assert(!enabled(loaded, "suggestionGlow"));
  assert(enabled(loaded, "glitter"));
});

test("the compact picker respects a saved preference for the original row", () => {
  assert.equal(readSettings(null).flags.compactPicker, true);
  assert.equal(readSettings('{"flags":{"icons":false}}').flags.compactPicker, false);
  assert.equal(readSettings('{"flags":{"icons":true,"compactPicker":false}}').flags.compactPicker, false);
});

test("invalid appearance data falls back to the default settings", () => {
  for (const raw of ["null", "{", '{"theme":"constructor","mode":"a","seconds":0,"strength":-25,"flags":{"icons":12}}']) {
    assert.deepEqual(readSettings(raw), readSettings(null));
  }
});

test("glitter travels anticlockwise on a continuous, rounded perimeter", () => {
  const edge = perimeter(720, 60, 20);
  assert(edge.point(0)[0] === 700 && edge.point(0)[1] === 0);
  assert(edge.point(35)[0] < edge.point(0)[0]);
  assert(Math.abs(edge.point(edge.length/2)[0]-20) < 1e-6);
  assert(Math.abs(edge.point(edge.length/2)[1]-60) < 1e-6);
  assert(edge.point(edge.length/2+35)[0] > edge.point(edge.length/2)[0]);
  for (const radius of [0, 10, 20, 72]) {
    const track = perimeter(300, 48, radius);
    for (let i=-50; i<track.length+50; i+=.5) {
      const [x,y] = track.point(i);
      const [x2,y2] = track.point(i+.5);
      assert(x>=-1e-6 && x<=300+1e-6 && y>=-1e-6 && y<=48+1e-6);
      assert(Math.hypot(x-x2,y-y2) <= .500001);
    }
  }
});
