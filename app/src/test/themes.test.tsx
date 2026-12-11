import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Movie } from "../api";
import { PREFS_KEY } from "../appearance/preferences";
import { EFFECT_MS } from "../themes/fx/Completion";
import { registerBuiltInThemes, THEMES } from "../themes";
import { listThemes } from "../themes/registry";
import { DEFAULT_RENDERERS } from "../presentation/common/defaultRenderers";
import { memoryStore, renderApp, sleep } from "./helpers";

registerBuiltInThemes();

const SRC = join(__dirname, "..");
const APPROVED = ["arctic", "midnight-cinema", "noir", "cyberpunk", "synthwave", "retro-vhs", "rpg", "ronin", "corsair", "solarpunk"];

// ---- contrast -------------------------------------------------------------------------------

function tokens(css: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const start = css.indexOf(selector + " {");
  if (start < 0) return out;
  const body = css.slice(start, css.indexOf("}", start));
  for (const m of body.matchAll(/(--color-[a-z-]+):\s*(#[0-9a-f]{6})\b/gi)) out[m[1]] = m[2].toLowerCase();
  return out;
}

const base = tokens(readFileSync(join(SRC, "styles/tokens.css"), "utf8"), ":root");

function themeTokens(id: string) {
  if (id === "arctic") return base;
  const dir = join(SRC, "themes", id);
  const css = readdirSync(dir).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
  return { ...base, ...tokens(css, `[data-theme="${id}"]`) };
}

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// [foreground, background, minimum ratio]
const PAIRS: [string, string, number][] = [
  ["text", "bg", 4.5],
  ["text", "surface", 4.5],
  ["text", "surface-raised", 4.5],
  ["text", "surface-sunken", 4.5],
  ["text", "selection", 4.5],
  ["text-muted", "bg", 4.5],
  ["text-muted", "surface", 4.5],
  ["text-subtle", "surface", 3],
  ["accent-text", "accent", 4.5],
  ["nav-text", "nav-bg", 4.5],
  ["nav-active-text", "nav-active-bg", 4.5],
  ["success", "success-soft", 4.5],
  ["warning", "warning-soft", 4.5],
  ["danger", "danger-soft", 4.5],
  ["info", "info-soft", 4.5],
  ["neutral", "neutral-soft", 4.5],
  ["danger", "surface", 4.5],
  ["accent", "surface", 3],
  ["border-strong", "surface", 1.5],
];

describe("theme set", () => {
  it("is exactly the ten approved themes, Arctic first", () => {
    expect(listThemes().map((t) => t.id)).toEqual(APPROVED);
    for (const banned of ["indigo", "glass", "obsidian", "fintech", "strategy"]) {
      expect(listThemes().some((t) => t.id.includes(banned) || t.name.toLowerCase().includes(banned))).toBe(false);
    }
  });

  it.each(APPROVED)("%s meets text and status contrast in light and dark", (id) => {
    const t = themeTokens(id);
    const failures = PAIRS.filter(([fg, bg, min]) => contrast(t[`--color-${fg}`], t[`--color-${bg}`]) < min).map(
      ([fg, bg, min]) => `${fg} on ${bg}: ${contrast(t[`--color-${fg}`], t[`--color-${bg}`]).toFixed(2)} < ${min}`,
    );
    expect(failures).toEqual([]);
  });

  it.each(APPROVED.filter((id) => id !== "arctic"))("%s scopes every rule to itself and ships its own tokens", (id) => {
    const dir = join(SRC, "themes", id);
    const css = readdirSync(dir).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/(^|})\s*([^{}@]+)\{/g) ?? [];
    for (const r of rules) {
      const sel = r.replace(/^}?\s*/, "").replace(/\{$/, "").trim();
      if (/^(from|to|\d+%)/.test(sel)) continue; // keyframe steps
      // Ambient/effect classes are only mounted by this theme's own renderers.
      expect(sel.split(",").every((s) => s.trim().startsWith(`[data-theme="${id}"]`) || /^\.[a-z]+-/.test(s.trim()))).toBe(true);
    }
    expect(Object.keys(themeTokens(id)).filter((k) => tokens(css, `[data-theme="${id}"]`)[k]).length).toBeGreaterThan(25);
  });
});

// ---- renderers ------------------------------------------------------------------------------

const movie: Movie = {
  id: 7, folderId: 1, path: "D:\\f\\a.mkv", fileName: "a.mkv", extension: "mkv", size: 1, sizeText: "1 Б",
  missing: false, addedAt: 0, title: "Северный ветер", year: 2019, rating: 8, genres: [], comment: "", poster: null,
};

describe.each(THEMES.map((t) => [t.id, t]))("theme %s renderers", (_id, def) => {
  it("load lazily into valid renderers that fall back to the shared ones", async () => {
    const mod = await def.load();
    const r = { ...DEFAULT_RENDERERS, ...(mod.renderers ?? {}) };
    const { container, unmount } = render(
      <>
        <r.Brand />
        <r.Poster movie={movie} />
      </>,
    );
    expect(container.textContent).toContain("Movie Library");
    expect(container.textContent).toContain("СВ");
    // Only real data in placeholders: no invented ratings, actors or durations.
    expect(container.textContent).not.toMatch(/мин\b|актёр|★/);
    unmount();
    expect(r.CompletionEffect).toBeTruthy();
  });

  it("completion effect reports done and never plays sound", async () => {
    vi.useFakeTimers();
    const mod = await def.load();
    const Effect = mod.renderers!.CompletionEffect!;
    const done = vi.fn();
    const { container } = render(<Effect event={{ type: "download-completed", id: 1, name: "Фильм.mkv" }} onDone={done} />);
    expect(container.textContent).toContain("Фильм.mkv");
    expect(container.querySelector("audio, video")).toBeNull();
    act(() => vi.advanceTimersByTime(EFFECT_MS + 10));
    expect(done).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe("no sound anywhere", () => {
  it("no audio APIs in the source", () => {
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.(tsx?|css)$/.test(f) && !d.includes("test") ? [join(d, f)] : []));
    const hits = walk(SRC).filter((f) => /new Audio\(|AudioContext|<audio|\.mp3|\.wav|\.ogg/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});

// ---- motion contract in the running app -----------------------------------------------------

function setReducedMotion(on: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: on && q.includes("reduce"), media: q, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const startWith = (theme: string, animations = true) =>
  renderApp({ store: memoryStore({ [PREFS_KEY]: JSON.stringify({ layout: "media-station", theme, density: "standard", animations }) }) });

describe("motion", () => {
  afterEach(() => setReducedMotion(false));

  it("mounts ambient only with animations on, visible window and no reduced-motion request", async () => {
    const r = await startWith("synthwave");
    expect(screen.getByTestId("ambient")).toBeTruthy();
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(screen.queryByTestId("ambient")).toBeNull();
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(screen.getByTestId("ambient")).toBeTruthy();
    r.unmount();

    const off = await startWith("synthwave", false);
    expect(document.documentElement.dataset.motion).toBe("off");
    expect(screen.queryByTestId("ambient")).toBeNull();
    off.unmount();

    setReducedMotion(true);
    await startWith("synthwave", true);
    expect(document.documentElement.dataset.motion).toBe("off");
    expect(screen.queryByTestId("ambient")).toBeNull();
  });

  it("plays a completion effect only for an observed transition to completed", async () => {
    const { backend } = await startWith("noir");
    // Completed downloads already in the first list: no effect.
    await act(() => sleep(900));
    expect(screen.queryByTestId("completion")).toBeNull();
    // A real transition: running -> completed.
    const d = backend.downloads.find((x) => x.id === 1)!;
    d.downloaded = d.total!;
    d.status = "completed";
    await waitFor(() => expect(screen.getByTestId("completion").textContent).toContain("Механическое сердце 2021.mkv"), { timeout: 2500 });
    // Pausing, failing or re-listing does not produce more.
    await waitFor(() => expect(screen.queryByTestId("completion")).toBeNull(), { timeout: EFFECT_MS + 1500 });
    backend.downloads.find((x) => x.id === 5)!.status = "failed";
    await act(() => sleep(900));
    expect(screen.queryByTestId("completion")).toBeNull();
  }, 10000);

  it("shows a confirmed import, and a theme switch drops pending effects", async () => {
    const { backend } = await startWith("rpg");
    await act(() => backend.emitLibraryChanged(2));
    expect((await screen.findByTestId("completion")).textContent).toContain("добавлено: 2");
    fireEvent.click(within(screen.getByRole("navigation", { name: "Разделы" })).getByRole("button", { name: /^Настройки/ }));
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Тема" })).getByRole("radio", { name: /^Ronin/ }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("ronin"));
    expect(screen.queryByTestId("completion")).toBeNull();
    await act(() => backend.emitLibraryChanged(0));
    expect(screen.queryByTestId("completion")).toBeNull();
  });
});

describe("switching through all ten themes", () => {
  it("keeps drafts, selection and a running download, with no writes", async () => {
    const { backend } = await renderApp();
    fireEvent.click((await screen.findAllByText("Город под дождём"))[0]);
    fireEvent.change(await screen.findByLabelText("Комментарий"), { target: { value: "не сохранено" } });
    const nav = within(screen.getByRole("navigation", { name: "Разделы" }));
    fireEvent.click(nav.getByRole("button", { name: /^Настройки/ }));
    const before = backend.downloads.find((d) => d.id === 1)!.status;
    for (const t of [...THEMES.slice(1), THEMES[0]]) {
      fireEvent.click(within(screen.getByRole("radiogroup", { name: "Тема" })).getByRole("radio", { name: new RegExp(`^${t.name}`) }));
      await waitFor(() => expect(document.documentElement.dataset.theme).toBe(t.id));
    }
    fireEvent.click(nav.getByRole("button", { name: /^Библиотека/ }));
    expect((screen.getByLabelText("Комментарий") as HTMLTextAreaElement).value).toBe("не сохранено");
    expect(screen.getByRole("row", { selected: true }).textContent).toContain("Город под дождём");
    expect(backend.downloads.find((d) => d.id === 1)!.status).toBe(before);
    expect(backend.count("update_movie") + backend.count("pause_download") + backend.count("resume_download") + backend.count("set_download_settings")).toBe(0);
  });
});
