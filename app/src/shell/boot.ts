// Start-up: resolve stored appearance, apply it to <html>, load the theme, then render. Any
// failure here falls back (Arctic, Media Station) instead of blocking start.
import { applyToDocument, loadPrefs } from "../appearance/preferences";
import { registerBuiltInLayouts } from "../layouts";
import { hasLayout, resolveLayout } from "../layouts/registry";
import { browserStore, type KeyValueStore } from "../platform/storage";
import { registerBuiltInThemes } from "../themes";
import { hasTheme, loadTheme } from "../themes/registry";
import type { AppProps } from "./App";

export async function prepareApp(store: KeyValueStore = browserStore()): Promise<AppProps> {
  registerBuiltInThemes();
  registerBuiltInLayouts();
  const prefs = loadPrefs(store, { layout: hasLayout, theme: hasTheme });
  const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { theme, failed } = await loadTheme(prefs.theme);
  applyToDocument({
    theme: theme.def.id,
    layout: resolveLayout(prefs.layout).id,
    density: prefs.density,
    motion: prefs.animations && !reduced,
    colorScheme: theme.def.colorScheme,
  });
  return {
    initialPrefs: prefs,
    initialTheme: theme,
    initialError: failed ? `Не удалось загрузить тему «${failed.name}» (${failed.reason}). Включена Arctic.` : null,
    store,
  };
}
