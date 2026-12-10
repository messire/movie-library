import { render } from "@testing-library/react";
import type { KeyValueStore } from "../platform/storage";
import { App } from "../shell/App";
import { prepareApp } from "../shell/boot";
import { installMockBackend, type Fixture } from "../demo/mockBackend";

export function memoryStore(init: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...init };
  return { data, get: (k) => data[k] ?? null, set: (k, v) => void (data[k] = v) };
}

export const brokenStore = (): KeyValueStore => ({
  get: () => {
    throw new Error("storage disabled");
  },
  set: () => {
    throw new Error("storage disabled");
  },
});

export async function renderApp(opts: { fixture?: Fixture; store?: KeyValueStore } = {}) {
  const backend = installMockBackend(opts.fixture ?? "demo");
  const props = await prepareApp(opts.store ?? memoryStore());
  const utils = render(<App {...props} />);
  return { backend, ...utils };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
