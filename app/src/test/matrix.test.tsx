// Integration matrix (#9): every layout × every theme is the same app. Each combination is
// rendered against the mock backend (level: contract, not end-to-end), and both sections must
// offer every operation, name every download state in words and keep the inspector and the
// download settings reachable. Switching mid-download must not duplicate polling or writes.
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LAYOUTS } from "../layouts";
import { THEMES } from "../themes";
import { PREFS_KEY } from "../appearance/preferences";
import { STATE_LABEL } from "../features/downloads/model";
import { memoryStore, renderApp, sleep } from "./helpers";

const nav = (name: string) =>
  fireEvent.click(within(screen.getByRole("navigation", { name: "Разделы" })).getByRole("button", { name: new RegExp(`^${name}`) }));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pick = (group: string, name: string) =>
  fireEvent.click(within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name: new RegExp(`^${esc(name)}`) }));
const findMovie = async (title: string) => (await screen.findAllByText(title))[0].closest('[role="option"], tr') as HTMLElement;

const COMBOS = LAYOUTS.flatMap((l) => THEMES.map((t) => [l.id, t.id] as const));

describe("integration matrix", () => {
  it("covers 4 layouts × 10 themes", () => {
    expect(LAYOUTS).toHaveLength(4);
    expect(THEMES).toHaveLength(10);
    expect(COMBOS).toHaveLength(40);
  });

  it.each(COMBOS)("%s × %s: both sections offer every operation", async (layout, theme) => {
    const { backend } = await renderApp({
      store: memoryStore({ [PREFS_KEY]: JSON.stringify({ layout, theme, density: "standard", animations: true }) }),
    });
    const html = document.documentElement.dataset;
    expect([html.layout, html.theme]).toEqual([layout, theme]);

    // Library: header actions, search, selection, inspector with edit/open/reveal.
    if (layout === "showcase") {
      expect(await screen.findByRole("heading", { name: "Недавно добавленные" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Весь каталог" }));
    }
    expect(await screen.findByRole("button", { name: "Добавить папку" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Обновить" })).toBeTruthy();
    expect(await screen.findByRole("searchbox", { name: "Поиск" })).toBeTruthy();
    fireEvent.click(await findMovie("Город под дождём"));
    const inspector = await screen.findByRole("complementary", { name: "Фильм" });
    for (const b of ["Открыть", "Показать в папке", "Сохранить"]) expect(within(inspector).getByRole("button", { name: b })).toBeTruthy();
    expect(within(inspector).getByLabelText("Год")).toBeTruthy();

    // Downloads: add by link and by file, every state in words, every row action, settings.
    nav("Загрузки");
    expect(await screen.findByRole("heading", { name: "Загрузки", level: 1 })).toBeTruthy();
    const list = await screen.findByRole(layout === "archive" ? "table" : "list", { name: "Загрузки" });
    await within(list).findByText("Механическое сердце 2021.mkv");
    for (const s of Object.values(STATE_LABEL)) expect(within(list).getAllByText(s).length).toBeGreaterThan(0);
    for (const b of ["Пауза", "Продолжить", "Повторить", "Убрать из списка", "Открыть", "Показать в папке"]) {
      expect(within(list).getAllByRole("button", { name: b }).length).toBeGreaterThan(0);
    }
    expect(screen.getByLabelText("Ссылка на файл или magnet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Скачать" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Открыть .torrent" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Настройки загрузок" }));
    expect(await screen.findByLabelText("Одновременно")).toBeTruthy();

    // Looking is not writing.
    for (const cmd of ["update_movie", "add_download", "remove_download", "set_download_settings"]) expect(backend.count(cmd)).toBe(0);
  });
});

describe("switching both ways during an active download", () => {
  it("keeps the editor draft and link, adds no polling, writes or completion effects", async () => {
    const { backend } = await renderApp();
    fireEvent.click(await findMovie("Город под дождём"));
    fireEvent.change(await screen.findByLabelText("Название"), { target: { value: "Черновик" } });
    nav("Загрузки");
    fireEvent.change(screen.getByLabelText("Ссылка на файл или magnet"), { target: { value: "https://example.org/keep.mkv" } });

    await act(() => sleep(100));
    const s0 = backend.count("list_downloads");
    await act(() => sleep(1500));
    const baseline = backend.count("list_downloads") - s0;

    nav("Настройки");
    // There and back again, for both settings.
    for (const [l, t] of [["Cinema", "Cyberpunk"], ["Archive", "Noir"], ["Noir (Dashboard)", "Retro VHS"], ["Media Station", "Arctic"]]) {
      pick("Компоновка", l);
      pick("Тема", t);
      await act(() => sleep(50));
    }
    const s1 = backend.count("list_downloads");
    await act(() => sleep(1500));
    // Same single feed: no extra timers left behind by unmounted layouts.
    expect(backend.count("list_downloads") - s1).toBeLessThanOrEqual(baseline + 1);

    nav("Загрузки");
    expect((screen.getByLabelText("Ссылка на файл или magnet") as HTMLInputElement).value).toBe("https://example.org/keep.mkv");
    expect(screen.queryAllByTestId("completion")).toHaveLength(0);
    nav("Библиотека");
    expect(((await screen.findByLabelText("Название")) as HTMLInputElement).value).toBe("Черновик");
    for (const cmd of ["update_movie", "add_download", "pause_download", "resume_download"]) expect(backend.count(cmd)).toBe(0);
  });
});
