import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { registerBuiltInLayouts } from "../layouts";
import { registerLayout } from "../layouts/registry";
import { registerBuiltInThemes } from "../themes";
import { registerTheme } from "../themes/registry";
import { arctic } from "../themes/arctic";
import { NavigationSlot, SectionSwitch } from "../slots/shell";
import { InspectorSlot, LibraryTableSlot } from "../slots/library";
import { AddDownloadSlot, DownloadListSlot } from "../slots/downloads";
import { SettingsSlot } from "../slots/settings";
import { brokenStore, memoryStore, renderApp, sleep } from "./helpers";
import { PREFS_KEY } from "../appearance/preferences";

// A second, deliberately minimal layout and two extra themes, registered like real modules.
registerBuiltInThemes();
registerBuiltInLayouts();
registerLayout({
  id: "test-plain",
  name: "Test Plain",
  description: "Минимальная компоновка для тестов",
  Preview: () => null,
  Component: () => (
    <div data-testid="plain">
      <NavigationSlot variant="sidebar" />
      <SectionSwitch
        views={{
          library: (
            <>
              <LibraryTableSlot scrollKey="plain" />
              <InspectorSlot />
            </>
          ),
          downloads: (
            <>
              <AddDownloadSlot />
              <DownloadListSlot scrollKey="plain-dl" />
            </>
          ),
          settings: <SettingsSlot />,
        }}
      />
    </div>
  ),
});
registerTheme({ ...arctic, id: "test-dark", name: "Test Dark", colorScheme: "dark", load: () => Promise.resolve({}) });
registerTheme({ ...arctic, id: "test-broken", name: "Test Broken", load: () => Promise.reject(new Error("stylesheet 404")) });

const nav = (name: string) => fireEvent.click(within(screen.getByRole("navigation", { name: "Разделы" })).getByRole("button", { name: new RegExp(name) }));
const pick = (group: string, name: string) => fireEvent.click(within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name: new RegExp(name) }));

describe("switching layout and theme", () => {
  it("keeps an unsaved movie draft, selection and link, and writes nothing", async () => {
    const { backend } = await renderApp();
    fireEvent.click(await screen.findByText("Город под дождём"));
    const title = await screen.findByLabelText("Название");
    fireEvent.change(title, { target: { value: "Город под дождём (режиссёрская версия)" } });

    nav("Загрузки");
    fireEvent.change(screen.getByLabelText("Ссылка на файл или magnet"), { target: { value: "https://example.org/new.mkv" } });

    nav("Настройки");
    pick("Компоновка", "Test Plain");
    pick("Тема", "Test Dark");
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("test-dark"));
    expect(screen.getByTestId("plain")).toBeTruthy();
    expect(document.documentElement.dataset.layout).toBe("test-plain");

    nav("Загрузки");
    expect((screen.getByLabelText("Ссылка на файл или magnet") as HTMLInputElement).value).toBe("https://example.org/new.mkv");
    nav("Библиотека");
    expect((screen.getByLabelText("Название") as HTMLInputElement).value).toBe("Город под дождём (режиссёрская версия)");
    expect(screen.getByRole("row", { selected: true }).textContent).toContain("Город под дождём");

    nav("Настройки");
    pick("Компоновка", "Media Station");
    pick("Тема", "Arctic");
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("arctic"));
    nav("Библиотека");
    expect((screen.getByLabelText("Название") as HTMLInputElement).value).toBe("Город под дождём (режиссёрская версия)");

    // No write happened along the way; saving now writes exactly once.
    expect(backend.count("update_movie")).toBe(0);
    expect(backend.count("add_download")).toBe(0);
    expect(backend.count("set_download_settings")).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    fireEvent.click(screen.getByRole("button", { name: /Сохран/ }));
    await waitFor(() => expect(backend.count("update_movie")).toBe(1));
    await sleep(50);
    expect(backend.count("update_movie")).toBe(1);
  });

  it("persists the choice and restores it on the next start", async () => {
    const store = memoryStore();
    const first = await renderApp({ store });
    nav("Настройки");
    pick("Компоновка", "Test Plain");
    pick("Тема", "Test Dark");
    fireEvent.click(screen.getByRole("radio", { name: "Компактная" }));
    await waitFor(() => expect(JSON.parse(store.data[PREFS_KEY])).toMatchObject({ layout: "test-plain", theme: "test-dark", density: "compact" }));
    first.unmount();

    await renderApp({ store });
    expect(screen.getByTestId("plain")).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe("test-dark");
    expect(document.documentElement.dataset.density).toBe("compact");
  });

  it("falls back to Arctic with a message when a theme fails to load", async () => {
    await renderApp();
    nav("Настройки");
    pick("Тема", "Test Broken");
    expect(await screen.findByText(/Не удалось загрузить тему «Test Broken».*stylesheet 404.*Arctic/)).toBeTruthy();
    expect(document.documentElement.dataset.theme).toBe("arctic");
  });

  it("starts with defaults when stored values are unknown or storage is unavailable", async () => {
    const store = memoryStore({ [PREFS_KEY]: JSON.stringify({ layout: "gone", theme: "gone" }) });
    const r = await renderApp({ store });
    expect(document.documentElement.dataset.layout).toBe("media-station");
    expect(document.documentElement.dataset.theme).toBe("arctic");
    r.unmount();
    await renderApp({ store: brokenStore() });
    expect(await screen.findByText("Город под дождём")).toBeTruthy();
  });

  it("turns animations off and honours it on <html>", async () => {
    await renderApp();
    expect(document.documentElement.dataset.motion).toBe("on");
    nav("Настройки");
    fireEvent.click(screen.getByRole("checkbox", { name: "Анимации" }));
    expect(document.documentElement.dataset.motion).toBe("off");
  });
});

describe("one owner for data and polling", () => {
  it("polls downloads once however many views show them, and stops on unmount", async () => {
    const { backend, unmount } = await renderApp();
    // Library section: dock list (fast), dock summary and nav badge (slow) share one feed.
    await sleep(50);
    const start = backend.count("list_downloads");
    await act(() => sleep(1500));
    const library = backend.count("list_downloads") - start;
    expect(library).toBeGreaterThanOrEqual(1);
    expect(library).toBeLessThanOrEqual(3);

    nav("Загрузки");
    const s2 = backend.count("list_downloads");
    await act(() => sleep(1500));
    expect(backend.count("list_downloads") - s2).toBeLessThanOrEqual(4);

    unmount();
    const after = backend.count("list_downloads");
    await sleep(1600);
    expect(backend.count("list_downloads")).toBe(after);
  });

  it("loads the library once per search and the settings once per session", async () => {
    const { backend } = await renderApp();
    await screen.findByText("Город под дождём");
    await sleep(300);
    expect(backend.count("list_movies")).toBe(1);
    nav("Настройки");
    await screen.findByDisplayValue("C:\\Users\\user\\Downloads");
    nav("Загрузки");
    fireEvent.click(screen.getByRole("button", { name: "Настройки загрузок" }));
    nav("Настройки");
    expect(backend.count("download_settings")).toBe(1);
  });

  it("keeps the library listener single across layout switches", async () => {
    const { backend } = await renderApp();
    await screen.findByText("Город под дождём");
    nav("Настройки");
    pick("Компоновка", "Test Plain");
    pick("Компоновка", "Media Station");
    nav("Библиотека");
    await sleep(300);
    const before = backend.count("list_movies");
    await act(() => backend.emitLibraryChanged(1));
    await sleep(50);
    expect(backend.count("list_movies") - before).toBe(1);
  });
});
