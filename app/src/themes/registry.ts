// Theme registry. Themes register themselves from themes/index.ts; nothing else in the app knows
// theme ids. Arctic is the default and the fallback for unknown ids and failed loads.
import type { ThemeDefinition, ThemeModule } from "./types";

export const DEFAULT_THEME = "arctic";

const themes = new Map<string, ThemeDefinition>();

export function registerTheme(def: ThemeDefinition) {
  if (!/^[a-z][a-z0-9-]*$/.test(def.id)) throw new Error(`Bad theme id: ${def.id}`);
  if (themes.has(def.id)) throw new Error(`Theme registered twice: ${def.id}`);
  themes.set(def.id, def);
}

export const listThemes = (): ThemeDefinition[] => [...themes.values()];
export const hasTheme = (id: string) => themes.has(id);

export function resolveTheme(id: string | null | undefined): ThemeDefinition {
  const def = (id && themes.get(id)) || themes.get(DEFAULT_THEME);
  if (!def) throw new Error("The default theme is not registered");
  return def;
}

export interface LoadedTheme {
  def: ThemeDefinition;
  module: ThemeModule;
}

export interface ThemeLoadResult {
  theme: LoadedTheme;
  /** Set when the requested theme failed and the fallback was used instead. */
  failed: { id: string; name: string; reason: string } | null;
}

const cache = new Map<string, Promise<ThemeModule>>();

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("тайм-аут загрузки")), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

/** Loads a theme; on any failure falls back to Arctic and reports why. Never rejects. */
export async function loadTheme(id: string, timeoutMs = 4000): Promise<ThemeLoadResult> {
  const def = resolveTheme(id);
  const unknown = def.id !== id ? { id, name: id, reason: "неизвестная тема" } : null;
  try {
    let p = cache.get(def.id);
    if (!p) {
      p = def.load();
      cache.set(def.id, p);
      // A failed load may be retried later.
      p.catch(() => cache.delete(def.id));
    }
    const module = await withTimeout(p, timeoutMs);
    return { theme: { def, module }, failed: unknown };
  } catch (e) {
    const fallback = resolveTheme(DEFAULT_THEME);
    const module = await fallback.load();
    return {
      theme: { def: fallback, module },
      failed: { id: def.id, name: def.name, reason: e instanceof Error ? e.message : String(e) },
    };
  }
}

/** For tests only. */
export function __resetThemes(defs: ThemeDefinition[]) {
  themes.clear();
  cache.clear();
  defs.forEach(registerTheme);
}
