// Appearance state: layout, theme, density and animations. Switching applies at once without a
// reload; feature state lives in the controllers above the layout, so nothing is lost.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { KeyValueStore } from "../platform/storage";
import { resolveLayout } from "../layouts/registry";
import { loadTheme, type LoadedTheme } from "../themes/registry";
import { RenderersProvider } from "../themes/renderers";
import { applyToDocument, savePrefs, type AppearancePrefs, type Density } from "./preferences";

export interface Appearance {
  prefs: AppearancePrefs;
  theme: LoadedTheme;
  /** The id being loaded while the previous theme stays on screen. */
  loadingTheme: string | null;
  /** Set when a theme failed to load and Arctic was used instead. */
  themeError: string | null;
  /** Animations really play: the user switch is on and the system does not ask to reduce motion. */
  motion: boolean;
  systemReducedMotion: boolean;
  setLayout: (id: string) => void;
  setTheme: (id: string) => void;
  setDensity: (d: Density) => void;
  setAnimations: (on: boolean) => void;
  dismissThemeError: () => void;
}

const Ctx = createContext<Appearance | null>(null);

function useReducedMotion() {
  const query = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const [reduced, setReduced] = useState(() => query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const on = () => setReduced(query.matches);
    query.addEventListener?.("change", on);
    return () => query.removeEventListener?.("change", on);
  }, [query]);
  return reduced;
}

export function AppearanceProvider({
  initialPrefs,
  initialTheme,
  initialError = null,
  store,
  children,
}: {
  initialPrefs: AppearancePrefs;
  initialTheme: LoadedTheme;
  initialError?: string | null;
  store: KeyValueStore;
  children: ReactNode;
}) {
  const [prefs, setPrefs] = useState<AppearancePrefs>({ ...initialPrefs, theme: initialTheme.def.id });
  const [theme, setLoadedTheme] = useState<LoadedTheme>(initialTheme);
  const [loadingTheme, setLoadingTheme] = useState<string | null>(null);
  const [themeError, setThemeError] = useState<string | null>(initialError);
  const reduced = useReducedMotion();
  const motion = prefs.animations && !reduced;
  const request = useRef(0);

  useEffect(() => {
    applyToDocument({
      theme: theme.def.id,
      layout: resolveLayout(prefs.layout).id,
      density: prefs.density,
      motion,
      colorScheme: theme.def.colorScheme,
    });
    savePrefs(store, { ...prefs, theme: theme.def.id }, theme.def, motion);
  }, [prefs, theme, motion, store]);

  const setTheme = useCallback((id: string) => {
    const n = ++request.current;
    setLoadingTheme(id);
    setThemeError(null);
    void loadTheme(id).then(({ theme: loaded, failed }) => {
      // Only the latest choice applies, however the loads finish.
      if (n !== request.current) return;
      setLoadedTheme(loaded);
      setPrefs((p) => ({ ...p, theme: loaded.def.id }));
      setLoadingTheme(null);
      if (failed) setThemeError(`Не удалось загрузить тему «${failed.name}» (${failed.reason}). Включена Arctic.`);
    });
  }, []);

  const setLayout = useCallback((id: string) => setPrefs((p) => ({ ...p, layout: resolveLayout(id).id })), []);
  const setDensity = useCallback((density: Density) => setPrefs((p) => ({ ...p, density })), []);
  const setAnimations = useCallback((animations: boolean) => setPrefs((p) => ({ ...p, animations })), []);
  const dismissThemeError = useCallback(() => setThemeError(null), []);

  const value = useMemo<Appearance>(
    () => ({
      prefs,
      theme,
      loadingTheme,
      themeError,
      motion,
      systemReducedMotion: reduced,
      setLayout,
      setTheme,
      setDensity,
      setAnimations,
      dismissThemeError,
    }),
    [prefs, theme, loadingTheme, themeError, motion, reduced, setLayout, setTheme, setDensity, setAnimations, dismissThemeError],
  );

  return (
    <Ctx.Provider value={value}>
      <RenderersProvider overrides={theme.module.renderers}>{children}</RenderersProvider>
    </Ctx.Provider>
  );
}

export function useAppearance(): Appearance {
  const v = useContext(Ctx);
  if (!v) throw new Error("AppearanceProvider is missing");
  return v;
}
