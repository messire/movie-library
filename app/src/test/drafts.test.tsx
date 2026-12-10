// Issue #14: input made while a save is in flight must survive the response.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { registerBuiltInLayouts } from "../layouts";
import { registerBuiltInThemes } from "../themes";
import { renderApp, sleep } from "./helpers";

registerBuiltInThemes();
registerBuiltInLayouts();

const nav = (name: string) =>
  fireEvent.click(within(screen.getByRole("navigation", { name: "Разделы" })).getByRole("button", { name: new RegExp(name) }));
const pick = (group: string, name: string) =>
  fireEvent.click(within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name: new RegExp(name) }));
const value = (label: string | RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;
const type = (label: string | RegExp, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
const inspector = () => screen.getByRole("complementary", { name: "Фильм" });
const saveMovie = () => fireEvent.click(within(inspector()).getByRole("button", { name: /Сохран/ }));
const settingsForm = () => screen.getByLabelText("Одновременно").closest("form") as HTMLFormElement;
const saveSettings = () => fireEvent.click(within(settingsForm()).getByRole("button", { name: /Сохран/ }));

async function openMovie(title: string) {
  fireEvent.click(await screen.findByText(title));
  await screen.findByLabelText("Название");
}

async function openSettings() {
  nav("Настройки");
  await screen.findByLabelText("Одновременно");
}

const flush = () => act(() => sleep(20));

describe("movie editor while saving (#14)", () => {
  it("keeps input typed during the request and saves it once on the next submit", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    type("Название", "A");
    const gate = backend.hold("update_movie");
    saveMovie();
    await waitFor(() => expect(gate.pending).toBe(1));
    type("Название", "B");
    await act(async () => gate.release());
    await flush();

    expect(backend.movies.find((m) => m.id === 3)!.title).toBe("A");
    expect(value("Название")).toBe("B");
    expect(within(inspector()).getByText("Есть несохранённые изменения")).toBeTruthy();
    expect(within(inspector()).getByRole("heading").textContent).toBe("A");

    saveMovie();
    await waitFor(() => expect(backend.movies.find((m) => m.id === 3)!.title).toBe("B"));
    await flush();
    expect(backend.count("update_movie")).toBe(2);
    expect(within(inspector()).queryByText("Есть несохранённые изменения")).toBeNull();
  });

  it("clears the draft after a save with no later edits", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    type("Комментарий", "новый");
    saveMovie();
    await waitFor(() => expect(backend.movies[2].comment).toBe("новый"));
    await flush();
    expect(within(inspector()).queryByText("Есть несохранённые изменения")).toBeNull();
    expect(value("Комментарий")).toBe("новый");
  });

  it("keeps the draft and allows a retry after an error", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    type("Название", "A");
    type("Год", "2001");
    const gate = backend.hold("update_movie");
    saveMovie();
    await waitFor(() => expect(gate.pending).toBe(1));
    await act(async () => gate.fail("диск недоступен"));
    await flush();
    expect(within(inspector()).getByText(/диск недоступен/)).toBeTruthy();
    expect(value("Название")).toBe("A");
    expect(value("Год")).toBe("2001");
    expect(backend.movies[2].title).toBe("Город под дождём");

    saveMovie();
    await waitFor(() => expect(backend.movies[2].title).toBe("A"));
    expect(backend.movies[2].year).toBe(2001);
    await flush();
    expect(within(inspector()).queryByText(/диск недоступен/)).toBeNull();
  });

  it("keeps later edits in several fields, ignores a repeated submit", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    type("Название", "A");
    const gate = backend.hold("update_movie");
    saveMovie();
    saveMovie();
    fireEvent.submit(screen.getByLabelText("Название").closest("form")!);
    await waitFor(() => expect(gate.pending).toBe(1));
    type("Год", "1999");
    type("Комментарий", "позже");
    await act(async () => gate.release());
    await flush();
    expect(backend.count("update_movie")).toBe(1);
    expect(backend.movies[2].title).toBe("A");
    expect(backend.movies[2].year).toBe(1998);
    expect([value("Название"), value("Год"), value("Комментарий")]).toEqual(["A", "1999", "позже"]);
  });

  it("does not move a late response onto another movie, and keeps both drafts", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    type("Название", "A");
    const gate = backend.hold("update_movie");
    saveMovie();
    await waitFor(() => expect(gate.pending).toBe(1));
    type("Название", "B");
    await openMovie("Сад камней");
    type("Комментарий", "другой фильм");
    await act(async () => gate.release());
    await flush();
    expect(within(inspector()).getByRole("heading").textContent).toBe("Сад камней");
    expect(value("Название")).toBe("Сад камней");
    expect(value("Комментарий")).toBe("другой фильм");
    expect(backend.movies.find((m) => m.title === "Сад камней")!.comment).toBe("");

    await openMovie("A");
    expect(value("Название")).toBe("B");
  });

  it("survives a layout and theme switch during the request", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    type("Название", "A");
    const gate = backend.hold("update_movie");
    saveMovie();
    await waitFor(() => expect(gate.pending).toBe(1));
    type("Название", "B");
    nav("Настройки");
    pick("Компоновка", "Cinema");
    pick("Тема", "Noir");
    await act(async () => gate.release());
    await flush();
    nav("Библиотека");
    await screen.findByLabelText("Название");
    expect(value("Название")).toBe("B");
    expect(backend.movies[2].title).toBe("A");
  });

  it("explicit cancel after the response returns to the saved values", async () => {
    const { backend } = await renderApp();
    await openMovie("Город под дождём");
    type("Название", "A");
    const gate = backend.hold("update_movie");
    saveMovie();
    await waitFor(() => expect(gate.pending).toBe(1));
    type("Название", "B");
    await act(async () => gate.release());
    await flush();
    fireEvent.click(within(inspector()).getByRole("button", { name: "Отменить изменения" }));
    expect(value("Название")).toBe("A");
    expect(within(inspector()).queryByText("Есть несохранённые изменения")).toBeNull();
    expect(backend.count("update_movie")).toBe(1);
  });
});

describe("download settings while saving (#14)", () => {
  it("keeps a value changed during the request and writes it once on the next submit", async () => {
    const { backend } = await renderApp();
    await openSettings();
    type("Одновременно", "7");
    const gate = backend.hold("set_download_settings");
    saveSettings();
    await waitFor(() => expect(gate.pending).toBe(1));
    type("Одновременно", "8");
    await act(async () => gate.release());
    await flush();

    expect(backend.settings.maxActive).toBe(7);
    expect(value("Одновременно")).toBe("8");
    expect(within(settingsForm()).queryByText("Сохранено.")).toBeNull();
    expect(within(settingsForm()).getByRole("button", { name: "Отменить изменения" })).toBeTruthy();

    saveSettings();
    await waitFor(() => expect(backend.settings.maxActive).toBe(8));
    await flush();
    expect(backend.count("set_download_settings")).toBe(2);
    expect(within(settingsForm()).getByText("Сохранено.")).toBeTruthy();
  });

  it("keeps the speed limit text, even an invalid one, typed during the request", async () => {
    const { backend } = await renderApp();
    await openSettings();
    type(/Ограничение скорости/, "5");
    type("Соединений на файл", "4");
    const gate = backend.hold("set_download_settings");
    saveSettings();
    await waitFor(() => expect(gate.pending).toBe(1));
    type(/Ограничение скорости/, "1,5x");
    await act(async () => gate.release());
    await flush();
    expect(backend.settings.speedLimit).toBe(5 * 1024 * 1024);
    expect(backend.settings.connections).toBe(4);
    expect(value(/Ограничение скорости/)).toBe("1,5x");
    expect(value("Соединений на файл")).toBe("4");
    expect(screen.getByText("Ограничение — неотрицательное число.")).toBeTruthy();
    type(/Ограничение скорости/, "1,5");
    saveSettings();
    await waitFor(() => expect(backend.settings.speedLimit).toBe(Math.round(1.5 * 1024 * 1024)));
  });

  it("keeps the draft after an error and saves on retry; repeated submit is ignored", async () => {
    const { backend } = await renderApp();
    await openSettings();
    type("Одновременно", "5");
    const gate = backend.hold("set_download_settings");
    saveSettings();
    fireEvent.submit(settingsForm());
    await waitFor(() => expect(gate.pending).toBe(1));
    await act(async () => gate.fail("нет доступа"));
    await flush();
    expect(backend.count("set_download_settings")).toBe(1);
    expect(screen.getByText(/нет доступа/)).toBeTruthy();
    expect(value("Одновременно")).toBe("5");
    saveSettings();
    await waitFor(() => expect(backend.settings.maxActive).toBe(5));
    expect(backend.count("set_download_settings")).toBe(2);
  });

  it("survives a section switch during the request", async () => {
    const { backend } = await renderApp();
    await openSettings();
    type("Одновременно", "7");
    const gate = backend.hold("set_download_settings");
    saveSettings();
    await waitFor(() => expect(gate.pending).toBe(1));
    type("Одновременно", "8");
    nav("Библиотека");
    await act(async () => gate.release());
    await flush();
    await openSettings();
    expect(value("Одновременно")).toBe("8");
    expect(backend.settings.maxActive).toBe(7);
  });
});
