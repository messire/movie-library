// Layout registry. Layouts register from layouts/index.ts. Media Station is the default and the
// fallback for unknown ids.
import type { LayoutDefinition } from "./types";

export const DEFAULT_LAYOUT = "media-station";

const layouts = new Map<string, LayoutDefinition>();

export function registerLayout(def: LayoutDefinition) {
  if (!/^[a-z][a-z0-9-]*$/.test(def.id)) throw new Error(`Bad layout id: ${def.id}`);
  if (layouts.has(def.id)) throw new Error(`Layout registered twice: ${def.id}`);
  layouts.set(def.id, def);
}

export const listLayouts = (): LayoutDefinition[] => [...layouts.values()];
export const hasLayout = (id: string) => layouts.has(id);

export function resolveLayout(id: string | null | undefined): LayoutDefinition {
  const def = (id && layouts.get(id)) || layouts.get(DEFAULT_LAYOUT);
  if (!def) throw new Error("The default layout is not registered");
  return def;
}

/** For tests only. */
export function __resetLayouts(defs: LayoutDefinition[]) {
  layouts.clear();
  defs.forEach(registerLayout);
}
