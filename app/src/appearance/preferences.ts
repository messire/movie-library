// Appearance preferences: stored locally, separate from download settings (which live in the
// app database). Unknown or broken values fall back to defaults instead of failing start-up.
import { readJson, writeJson, type KeyValueStore } from "../platform/storage";
import type { ThemeDefinition } from "../themes/types";

export type Density = "compact" | "standard";

export interface AppearancePrefs {
  layout: string;
  theme: string;
  density: Density;
  /** User switch; the system "reduce motion" setting still wins when it is on. */
  animations: boolean;
}

export const PREFS_KEY = "ml.appearance.v1";
/** Read by public/boot.js before any script loads, to paint the right background at once. */
export const BOOT_KEY = "ml.boot.v1";

export const DEFAULT_PREFS: AppearancePrefs = {
  layout: "media-station",
  theme: "arctic",
  density: "standard",
  animations: true,
};

export function loadPrefs(
  store: KeyValueStore,
  known: { layout: (id: string) => boolean; theme: (id: string) => boolean },
): AppearancePrefs {
  const raw = readJson<AppearancePrefs>(store, PREFS_KEY) ?? {};
  return {
    layout: typeof raw.layout === "string" && known.layout(raw.layout) ? raw.layout : DEFAULT_PREFS.layout,
    theme: typeof raw.theme === "string" && known.theme(raw.theme) ? raw.theme : DEFAULT_PREFS.theme,
    density: raw.density === "compact" || raw.density === "standard" ? raw.density : DEFAULT_PREFS.density,
    animations: typeof raw.animations === "boolean" ? raw.animations : DEFAULT_PREFS.animations,
  };
}

export function savePrefs(store: KeyValueStore, prefs: AppearancePrefs, theme: ThemeDefinition, motion: boolean) {
  writeJson(store, PREFS_KEY, prefs);
  writeJson(store, BOOT_KEY, {
    theme: theme.id,
    layout: prefs.layout,
    density: prefs.density,
    motion: motion ? "on" : "off",
    scheme: theme.colorScheme,
    bg: theme.swatches.bg,
    text: theme.swatches.text,
  });
}

export interface DocumentAppearance {
  theme: string;
  layout: string;
  density: Density;
  motion: boolean;
  colorScheme: "light" | "dark";
}

export function applyToDocument(a: DocumentAppearance, root: HTMLElement = document.documentElement) {
  root.dataset.theme = a.theme;
  root.dataset.layout = a.layout;
  root.dataset.density = a.density;
  root.dataset.motion = a.motion ? "on" : "off";
  root.style.colorScheme = a.colorScheme;
  // The boot script's inline colors only bridge the gap before CSS loads.
  root.style.removeProperty("background");
  root.style.removeProperty("color");
}
