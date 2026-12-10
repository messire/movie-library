import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LAYOUTS } from "../layouts";
import { PREFS_KEY } from "../appearance/preferences";
import { memoryStore, renderApp, sleep } from "./helpers";

const nav = (name: string) =>
  fireEvent.click(within(screen.getByRole("navigation", { name: "Разделы" })).getByRole("button", { name: new RegExp(`^${name}`) }));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pick = (group: string, name: string) =>
  fireEvent.click(within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name: new RegExp(`^${esc(name)}`) }));

const startIn = (layout: string) =>
  renderApp({ store: memoryStore({ [PREFS_KEY]: JSON.stringify({ layout, theme: "arctic", density: "standard", animations: true }) }) });

/** The movie list of whatever kind the layout shows: table rows or cards. */
async function findMovie(title: string) {
  return (await screen.findAllByText(title))[0].closest('[role="option"], tr') as HTMLElement;
}

describe.each(LAYOUTS.map((l) => [l.id, l.name]))("layout %s", (id) => {
  it("offers every library operation", async () => {
    const { backend } = await startIn(id);
    expect(document.documentElement.dataset.layout).toBe(id);
    if (id === "showcase") {
      // Dashboard first: real collections, random pick and a way to the full catalog.
      expect(await screen.findByRole("heading", { name: "Недавно добавленные" })).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Высоко оценённые" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Весь каталог" }));
      expect(await screen.findByRole("heading", { name: "Каталог" })).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "Добавить папку" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Обновить" })).toBeTruthy();
    fireEvent.change(await screen.findByRole("searchbox", { name: "Поиск" }), { target: { value: "дожд" } });
    await waitFor(() => expect(backend.calls.some((c) => c.cmd === "list_movies" && c.args.search === "дожд")).toBe(true));
    fireEvent.click(await findMovie("Город под дождём"));
    const inspector = await screen.findByRole("complementary", { name: "Фильм" });
    fireEvent.click(within(inspector).getByRole("button", { name: "Открыть" }));
    fireEvent.click(within(inspector).getByRole("button", { name: "Показать в папке" }));
    await waitFor(() => expect(backend.count("open_movie") + backend.count("reveal_movie")).toBe(2));
    fireEvent.change(within(inspector).getByLabelText("Год"), { target: { value: "1999" } });
    fireEvent.click(within(inspector).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(backend.count("update_movie")).toBe(1));
    expect(backend.calls.find((c) => c.cmd === "update_movie")!.args).toMatchObject({ id: 3, details: { year: 1999 } });
    // Folder removal keeps the system confirmation.
    backend.dialog.ask = false;
    fireEvent.click(screen.getAllByRole("button", { name: /Убрать папку/ })[0]);
    await waitFor(() => expect(backend.count("dialog:confirm")).toBe(1));
    expect(backend.count("remove_library_folder")).toBe(0);
  });

  it("offers every download operation with the same intents", async () => {
    const { backend } = await startIn(id);
    nav("Загрузки");
    expect(await screen.findByRole("heading", { name: "Загрузки", level: 1 })).toBeTruthy();
    const list = await screen.findByRole(id === "archive" ? "table" : "list", { name: "Загрузки" });
    await within(list).findByText("Механическое сердце 2021.mkv");
    // Every state is named in words, not only by color.
    for (const s of ["Загружается", "Поиск метаданных", "В очереди", "Пауза", "Ошибка", "Готово", "Готово, раздаётся"]) {
      expect(within(list).getAllByText(s).length).toBeGreaterThan(0);
    }
    fireEvent.click(within(list).getAllByRole("button", { name: "Пауза" })[0]);
    fireEvent.click(within(list).getByRole("button", { name: "Продолжить" }));
    fireEvent.click(within(list).getByRole("button", { name: "Повторить" }));
    await waitFor(() => expect(backend.count("pause_download")).toBe(1));
    await waitFor(() => expect(backend.count("resume_download")).toBe(2));
    expect(backend.calls.find((c) => c.cmd === "pause_download")!.args).toEqual({ id: 1 });

    fireEvent.change(screen.getByLabelText("Ссылка на файл или magnet"), { target: { value: "magnet:?xt=urn:btih:abc https://example.org/b.mkv" } });
    fireEvent.click(screen.getByRole("button", { name: "Скачать" }));
    await waitFor(() => expect(backend.count("add_download")).toBe(2));
    backend.dialog.open = ["C:\\t\\a.torrent"];
    fireEvent.click(screen.getByRole("button", { name: "Открыть .torrent" }));
    await waitFor(() => expect(backend.count("add_download")).toBe(3));

    // Removing a finished download still asks whether to delete the file.
    backend.dialog.ask = false;
    const done = within(list).getByText("Лето в Калиновке 2009.mkv").closest("li, tr") as HTMLElement;
    fireEvent.click(within(done).getByRole("button", { name: "Открыть" }));
    fireEvent.click(within(done).getByRole("button", { name: "Показать в папке" }));
    fireEvent.click(within(done).getByRole("button", { name: "Убрать из списка" }));
    await waitFor(() => expect(backend.count("remove_download")).toBe(1));
    expect(backend.calls.find((c) => c.cmd === "remove_download")!.args).toEqual({ id: 7, deleteFiles: false });
    expect(backend.count("dialog:confirm")).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "Настройки загрузок" }));
    expect(await screen.findByLabelText("Одновременно")).toBeTruthy();
  });

  it("keeps state when switching through all layouts", async () => {
    const { backend } = await startIn(id);
    if (id === "showcase") fireEvent.click(await screen.findByRole("button", { name: "Весь каталог" }));
    fireEvent.click(await findMovie("Сад камней"));
    fireEvent.change(await screen.findByLabelText("Комментарий"), { target: { value: "черновик" } });
    nav("Загрузки");
    fireEvent.change(screen.getByLabelText("Ссылка на файл или magnet"), { target: { value: "https://example.org/x.mkv" } });
    nav("Настройки");
    for (const l of [...LAYOUTS, LAYOUTS.find((x) => x.id === id)!]) {
      pick("Компоновка", l.name);
      expect(document.documentElement.dataset.layout).toBe(l.id);
      expect(screen.getByRole("heading", { name: "Настройки", level: 1 })).toBeTruthy();
    }
    nav("Загрузки");
    expect((screen.getByLabelText("Ссылка на файл или magnet") as HTMLInputElement).value).toBe("https://example.org/x.mkv");
    nav("Библиотека");
    expect((await screen.findByLabelText("Комментарий") as HTMLTextAreaElement).value).toBe("черновик");
    await act(() => sleep(50));
    expect(backend.count("update_movie") + backend.count("add_download") + backend.count("set_download_settings")).toBe(0);
  });
});

describe("Media Station dock", () => {
  it("collapses, remembers it and still shows the live summary", async () => {
    const store = memoryStore();
    await renderApp({ store });
    const dock = await screen.findByRole("region", { name: "Панель загрузок" });
    expect(await within(dock).findByText("Механическое сердце 2021.mkv")).toBeTruthy();
    fireEvent.click(within(dock).getByRole("button", { name: "Свернуть панель загрузок" }));
    expect(within(dock).queryByText("Механическое сердце 2021.mkv")).toBeNull();
    expect(within(dock).getByText(/3 активные/)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("ml.layout-ui.v1")!)).toMatchObject({ "media-station.dockCollapsed": true });
    fireEvent.click(within(dock).getByRole("button", { name: "Все загрузки" }));
    expect(await screen.findByRole("heading", { name: "Загрузки", level: 1 })).toBeTruthy();
  });

  it("resizes with the keyboard within limits", async () => {
    await renderApp();
    const sep = await screen.findByRole("separator", { name: "Высота панели загрузок" });
    const before = Number(sep.getAttribute("aria-valuenow"));
    fireEvent.keyDown(sep, { key: "ArrowUp" });
    expect(Number(sep.getAttribute("aria-valuenow"))).toBe(before + 16);
    fireEvent.keyDown(sep, { key: "End" });
    expect(sep.getAttribute("aria-valuenow")).toBe(sep.getAttribute("aria-valuemax"));
  });
});
