import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { clearMocks } from "@tauri-apps/api/mocks";
import { __resetLayoutPrefs } from "../appearance/layoutPrefs";

// jsdom lacks these browser APIs.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

afterEach(async () => {
  cleanup();
  // Let unmount cleanups (event unlisten) finish before the mocked IPC goes away.
  await new Promise((r) => setTimeout(r, 0));
  clearMocks();
  localStorage.clear();
  __resetLayoutPrefs();
});
