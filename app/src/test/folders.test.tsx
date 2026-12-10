// Issue #15: removing a library folder closes the inspector of a removed movie and drops its draft.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { registerBuiltInLayouts } from "../layouts";
import { registerBuiltInThemes } from "../themes";
import { renderApp, sleep } from "./helpers";

registerBuiltInThemes();
registerBuiltInLayouts();

// Fixture: folder 1 "D:\Фильмы" holds "Город под дождём" (id 3) and "Сад камней" (id 12);
// folder 2 (the long E:\ path) holds "Механическое сердце" (id 5).
const FOLDER1 = "D:\\Фильмы";

const nav = (name: string) =>
  fireEvent.click(within(screen.getByRole("navigation", { name: "Разделы" })).getByRole("button", { name: new RegExp(name) }));
const pick = (group: string, name: string) =>
  fireEvent.click(within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name: new RegExp(name) }));
const inspector = () => screen.queryByRole("complementary", { name: "Фильм" });
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const flush = () => act(() => sleep(30));

async function openMovie(title: string) {
  fireEvent.click(await screen.findByText(title));
  await screen.findByLabelText("Название");
}

function removeButton(path: string) {
  return screen.getAllByRole("button", { name: `Убрать папку ${path}` })[0];
}

async function removeFolder(path: string) {
  fireEvent.click(removeButton(path));
  await flush();
}

const folder2 = (b: { folders: { id: number; path: string }[] }) => b.folders.find((f) => f.id === 2)!.path;

describe("removing a library folder (#15)", () => {
  it("closes the inspector of a removed movie and drops its draft", async () => {
    const { backend } = await renderApp();
    await openMovie("Механическое сердце");
    fireEvent.change(screen.getByLabelText("Комментарий"), { target: { value: "другая папка" } });
    await openMovie("Город под дождём");
    fireEvent.change(screen.getByLabelText("Название"), { target: { value: "черновик" } });

    await removeFolder(FOLDER1);
    await waitFor(() => expect(inspector()).toBeNull());
    expect(backend.count("remove_library_folder")).toBe(1);
    expect(screen.queryByRole("button", { name: "Открыть" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Показать в папке" })).toBeNull();
    expect(screen.queryByText("Город под дождём")).toBeNull();
    // Files stay on disk: only the library command ran.
    expect(backend.count("open_movie") + backend.count("reveal_movie") + backend.count("update_movie")).toBe(0);
    // The draft of a movie in another folder is kept.
    await openMovie("Механическое сердце");
    expect(value("Комментарий")).toBe("другая папка");
  });

  it("changes nothing when the confirmation is cancelled", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    fireEvent.change(screen.getByLabelText("Название"), { target: { value: "черновик" } });
    backend.dialog.ask = false;
    await removeFolder(FOLDER1);
    expect(backend.count("dialog:confirm")).toBe(1);
    expect(backend.count("remove_library_folder")).toBe(0);
    expect(inspector()).not.toBeNull();
    expect(value("Название")).toBe("черновик");
  });

  it("changes nothing when the removal fails", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    fireEvent.change(screen.getByLabelText("Название"), { target: { value: "черновик" } });
    const gate = backend.hold("remove_library_folder");
    fireEvent.click(removeButton(FOLDER1));
    await waitFor(() => expect(gate.pending).toBe(1));
    await act(async () => gate.fail("база занята"));
    await flush();
    expect(await screen.findByText(/база занята/)).toBeTruthy();
    expect(inspector()).not.toBeNull();
    expect(value("Название")).toBe("черновик");
  });

  it("keeps the selection and draft when another folder is removed", async () => {
    const { backend } = await renderApp();
    await openMovie("Механическое сердце");
    fireEvent.change(screen.getByLabelText("Комментарий"), { target: { value: "уйдёт" } });
    await openMovie("Город под дождём");
    fireEvent.change(screen.getByLabelText("Название"), { target: { value: "черновик" } });
    await removeFolder(folder2(backend));
    expect(backend.count("remove_library_folder")).toBe(1);
    expect(inspector()).not.toBeNull();
    expect(value("Название")).toBe("черновик");
    expect(screen.queryByText("Механическое сердце")).toBeNull();
  });

  it("keeps the inspector when a search only hides the movie, closes it after removal", async () => {
    await renderApp();
    await openMovie("Город под дождём");
    fireEvent.change(screen.getByLabelText("Название"), { target: { value: "черновик" } });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Сад" } });
    await act(() => sleep(300));
    expect(within(screen.getByRole("table")).queryByText("Город под дождём")).toBeNull();
    expect(inspector()).not.toBeNull();
    expect(value("Название")).toBe("черновик");

    await removeFolder(FOLDER1);
    await waitFor(() => expect(inspector()).toBeNull());
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    await act(() => sleep(300));
    expect(inspector()).toBeNull();
  });

  it("works the same after a layout switch", async () => {
    await renderApp();
    await openMovie("Город под дождём");
    nav("Настройки");
    pick("Компоновка", "Archive");
    nav("Библиотека");
    expect(inspector()).not.toBeNull();
    await removeFolder(FOLDER1);
    await waitFor(() => expect(inspector()).toBeNull());
  });

  it("does not bring the movie back from a reload that was in flight", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    const gate = backend.hold("list_movies");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "город" } });
    await waitFor(() => expect(gate.pending).toBe(1), { timeout: 1000 });
    fireEvent.click(removeButton(FOLDER1));
    await waitFor(() => expect(backend.count("remove_library_folder")).toBe(1));
    await waitFor(() => expect(gate.pending).toBe(2));
    await act(async () => gate.release());
    await flush();
    expect(inspector()).toBeNull();
    expect(screen.queryByText("Город под дождём")).toBeNull();
  });

  it("ignores a late save response for a removed movie", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    fireEvent.change(screen.getByLabelText("Название"), { target: { value: "черновик" } });
    const gate = backend.hold("update_movie");
    fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(gate.pending).toBe(1));
    await removeFolder(FOLDER1);
    await waitFor(() => expect(inspector()).toBeNull());
    await act(async () => gate.fail("Фильм не найден"));
    await flush();
    expect(inspector()).toBeNull();
    expect(screen.queryByText(/Фильм не найден/)).toBeNull();
  });
});
