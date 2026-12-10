// Shell state shared by every layout: the current section, sub-views and transient UI memory
// (open panels, scroll positions). It outlives layout and theme switches.
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

export type Section = "library" | "downloads" | "settings";
export type LibraryMode = "dashboard" | "catalog";

export const SECTIONS: { id: Section; title: string; icon: "library" | "downloads" | "settings" }[] = [
  { id: "library", title: "Библиотека", icon: "library" },
  { id: "downloads", title: "Загрузки", icon: "downloads" },
  { id: "settings", title: "Настройки", icon: "settings" },
];

export interface Navigation {
  section: Section;
  go: (s: Section) => void;
  /** Dashboard or full catalog, for layouts that have a dashboard. */
  libraryMode: LibraryMode;
  setLibraryMode: (m: LibraryMode) => void;
  /** Panel flags: download settings drawer, dock, etc. Keys are stable slot names. */
  panels: Record<string, boolean>;
  setPanel: (key: string, open: boolean) => void;
  /** Scroll offsets by region key; not reactive, read on mount. */
  scroll: Map<string, number>;
}

const Ctx = createContext<Navigation | null>(null);

export function NavigationProvider({ children, initial = "library" }: { children: ReactNode; initial?: Section }) {
  const [section, setSection] = useState<Section>(initial);
  const [libraryMode, setLibraryMode] = useState<LibraryMode>("dashboard");
  const [panels, setPanels] = useState<Record<string, boolean>>({});
  const scroll = useRef(new Map<string, number>()).current;
  const setPanel = useCallback((key: string, open: boolean) => setPanels((p) => (p[key] === open ? p : { ...p, [key]: open })), []);
  const value = useMemo(
    () => ({ section, go: setSection, libraryMode, setLibraryMode, panels, setPanel, scroll }),
    [section, libraryMode, panels, setPanel, scroll],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNavigation(): Navigation {
  const v = useContext(Ctx);
  if (!v) throw new Error("NavigationProvider is missing");
  return v;
}

/** Keeps a scroll region's offset across unmounts (layout switches, section changes). */
export function useScrollMemory<T extends HTMLElement>(key: string) {
  const { scroll } = useNavigation();
  return useCallback(
    (el: T | null) => {
      if (!el) return;
      const saved = scroll.get(key);
      if (saved !== undefined) el.scrollTop = saved;
      el.onscroll = () => scroll.set(key, el.scrollTop);
    },
    [key, scroll],
  );
}
