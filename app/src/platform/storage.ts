// Local storage that never throws: a blocked or broken store only means preferences are not kept.

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export function browserStore(): KeyValueStore {
  let store: Storage | null = null;
  try {
    store = window.localStorage;
  } catch {
    store = null;
  }
  return {
    get(key) {
      try {
        return store?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        store?.setItem(key, value);
      } catch {
        // Storage full or disabled: keep working with in-memory state.
      }
    },
  };
}

export function readJson<T>(store: KeyValueStore, key: string): Partial<T> | null {
  try {
    const raw = store.get(key);
    if (!raw) return null;
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" ? (v as Partial<T>) : null;
  } catch {
    return null;
  }
}

export function writeJson(store: KeyValueStore, key: string, value: unknown) {
  try {
    store.set(key, JSON.stringify(value));
  } catch {
    // Not kept, but the app keeps working.
  }
}
