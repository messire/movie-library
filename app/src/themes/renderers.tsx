import { createContext, useContext, useMemo, type ReactNode } from "react";
import { DEFAULT_RENDERERS } from "../presentation/common/defaultRenderers";
import type { Renderers } from "./types";

const Ctx = createContext<Renderers>(DEFAULT_RENDERERS);

/** Merges the active theme's renderers over the shared ones; missing pieces fall back. */
export function RenderersProvider({ overrides, children }: { overrides?: Partial<Renderers>; children: ReactNode }) {
  const value = useMemo(() => ({ ...DEFAULT_RENDERERS, ...(overrides ?? {}) }), [overrides]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useRenderers = () => useContext(Ctx);
