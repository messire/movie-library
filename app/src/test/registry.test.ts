import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, loadPrefs, PREFS_KEY, savePrefs, BOOT_KEY } from "../appearance/preferences";
import { registerBuiltInLayouts, LAYOUTS } from "../layouts";
import { hasLayout, listLayouts, registerLayout, resolveLayout } from "../layouts/registry";
import { registerBuiltInThemes, THEMES } from "../themes";
import { __resetThemes, hasTheme, listThemes, loadTheme, registerTheme, resolveTheme } from "../themes/registry";
import { arctic } from "../themes/arctic";
import { brokenStore, memoryStore } from "./helpers";
import type { ThemeDefinition } from "../themes/types";

registerBuiltInThemes();
registerBuiltInLayouts();

describe("registries", () => {
  it("register every built-in theme and layout once, with unique ids", () => {
    expect(listThemes().map((t) => t.id)).toEqual(THEMES.map((t) => t.id));
    expect(listLayouts().map((l) => l.id)).toEqual(LAYOUTS.map((l) => l.id));
    expect(() => registerTheme(arctic)).toThrow(/twice/);
    expect(() => registerLayout(LAYOUTS[0])).toThrow(/twice/);
  });
  it("fall back to Arctic and Media Station for unknown ids", () => {
    expect(resolveTheme("no-such").id).toBe("arctic");
    expect(resolveTheme(null).id).toBe("arctic");
    expect(resolveLayout("no-such").id).toBe("media-station");
  });
  it("every theme has the fields the picker and boot script need", () => {
    for (const t of listThemes()) {
      expect(t.name).toBeTruthy();
      expect(t.description).toBeTruthy();
      expect(["light", "dark"]).toContain(t.colorScheme);
      for (const c of Object.values(t.swatches)) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});

describe("theme loading", () => {
  const broken: ThemeDefinition = { ...arctic, id: "broken", name: "Сломанная", load: () => Promise.reject(new Error("css 404")) };
  const slow: ThemeDefinition = { ...arctic, id: "slow", name: "Медленная", load: () => new Promise(() => {}) };

  it("falls back to Arctic when the stylesheet fails, and says why", async () => {
    __resetThemes([...THEMES, broken, slow]);
    const r = await loadTheme("broken");
    expect(r.theme.def.id).toBe("arctic");
    expect(r.failed).toMatchObject({ id: "broken", reason: "css 404" });
  });
  it("falls back on a load that never finishes", async () => {
    const r = await loadTheme("slow", 30);
    expect(r.theme.def.id).toBe("arctic");
    expect(r.failed?.reason).toMatch(/тайм-аут/);
    __resetThemes(THEMES);
  });
  it("reports an unknown id but still starts with Arctic", async () => {
    const r = await loadTheme("gone");
    expect(r.theme.def.id).toBe("arctic");
    expect(r.failed?.id).toBe("gone");
  });
});

describe("appearance preferences", () => {
  const known = { layout: hasLayout, theme: hasTheme };
  it("default to Arctic, Media Station, standard density and animations on", () => {
    expect(loadPrefs(memoryStore(), known)).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS).toMatchObject({ theme: "arctic", layout: "media-station", animations: true });
  });
  it("drop unknown or malformed values field by field", () => {
    const store = memoryStore({ [PREFS_KEY]: JSON.stringify({ layout: "x", theme: "arctic", density: "huge", animations: false }) });
    expect(loadPrefs(store, known)).toEqual({ ...DEFAULT_PREFS, animations: false });
    expect(loadPrefs(memoryStore({ [PREFS_KEY]: "{not json" }), known)).toEqual(DEFAULT_PREFS);
  });
  it("survive storage that throws", () => {
    expect(loadPrefs(brokenStore(), known)).toEqual(DEFAULT_PREFS);
  });
  it("store the boot hints next to the preferences", () => {
    const store = memoryStore();
    savePrefs(store, DEFAULT_PREFS, arctic, true);
    expect(JSON.parse(store.data[BOOT_KEY])).toMatchObject({ theme: "arctic", bg: arctic.swatches.bg, motion: "on" });
  });
});
