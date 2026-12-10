// Per-layout UI preferences that should survive restarts: panel sizes, collapsed dock, columns,
// card size. Stored locally under one key; a bad value falls back to the default.
import { useCallback, useState } from "react";
import { browserStore, readJson, writeJson } from "../platform/storage";

const KEY = "ml.layout-ui.v1";
const store = browserStore();
let cache: Record<string, unknown> | null = null;

function all(): Record<string, unknown> {
  if (!cache) cache = (readJson<Record<string, unknown>>(store, KEY) as Record<string, unknown>) ?? {};
  return cache;
}

export function useLayoutPref<T>(key: string, fallback: T, valid: (v: unknown) => v is T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const v = all()[key];
    return valid(v) ? v : fallback;
  });
  const set = useCallback(
    (v: T) => {
      setValue(v);
      cache = { ...all(), [key]: v };
      writeJson(store, KEY, cache);
    },
    [key],
  );
  return [value, set];
}

export const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const isBool = (v: unknown): v is boolean => typeof v === "boolean";
export const oneOf =
  <T extends string>(...opts: T[]) =>
  (v: unknown): v is T =>
    typeof v === "string" && (opts as string[]).includes(v);
export const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** For tests only. */
export function __resetLayoutPrefs() {
  cache = null;
}
