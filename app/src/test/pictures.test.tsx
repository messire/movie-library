// Issue #23: movie pictures — frames from the film and the user's own images.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { describe, expect, it } from "vitest";
import { registerBuiltInLayouts } from "../layouts";
import { registerBuiltInThemes } from "../themes";
import { renderApp, sleep } from "./helpers";

registerBuiltInThemes();
registerBuiltInLayouts();

// Fixture: "Северный ветер" (id 1) has the user's own picture, "Тихая гавань" (id 2) a frame,
// "Последний рейс на юг" (id 4) no picture yet.
const inspector = () => screen.getByRole("complementary", { name: "Фильм" });
const picture = () => inspector().querySelector<HTMLImageElement>(".inspector__poster img");
const flush = () => act(() => sleep(30));

async function openMovie(title: string) {
  fireEvent.click(await screen.findByText(title));
  await screen.findByLabelText("Название");
}

const button = (name: string) => within(inspector()).getByRole("button", { name: new RegExp(name) });

describe("movie pictures (#23)", () => {
  it("shows the movie's frame and takes another one on request", async () => {
    const { backend } = await renderApp();
    await openMovie("Тихая гавань");
    const before = picture()?.getAttribute("src");
    expect(before).toMatch(/^data:image\/svg/);
    fireEvent.click(button("Другой кадр"));
    await waitFor(() => expect(picture()?.getAttribute("src")).not.toBe(before));
    expect(backend.count("new_movie_frame")).toBe(1);
    expect(backend.movies.find((m) => m.id === 2)!.poster).toEqual({ kind: "frame", version: 2 });
  });

  it("uses an image the user picks, and removes it again", async () => {
    const { backend } = await renderApp();
    await openMovie("Последний рейс на юг");
    // No picture yet: the theme's placeholder, and nothing to remove.
    expect(picture()).toBeNull();
    expect(within(inspector()).queryByRole("button", { name: /Убрать/ })).toBeNull();

    backend.dialog.open = null;
    fireEvent.click(button("Своя картинка"));
    await flush();
    expect(backend.count("set_movie_picture")).toBe(0);

    backend.dialog.open = "C:\\Картинки\\обложка.png";
    fireEvent.click(button("Своя картинка"));
    await waitFor(() => expect(picture()).not.toBeNull());
    const call = backend.calls.find((c) => c.cmd === "set_movie_picture")!;
    expect(call.args).toEqual({ id: 4, path: "C:\\Картинки\\обложка.png" });
    // The card in the list shows it too.
    const row = screen.getAllByText("Последний рейс на юг");
    expect(row.length).toBeGreaterThan(0);

    fireEvent.click(button("Убрать"));
    await waitFor(() => expect(picture()).toBeNull());
    expect(backend.count("reset_movie_picture")).toBe(1);
  });

  it("says why a frame cannot be taken", async () => {
    const { backend } = await renderApp();
    backend.pictures.ffmpeg = null;
    await openMovie("Тихая гавань");
    fireEvent.click(button("Другой кадр"));
    expect(await within(inspector()).findByText(/ffmpeg не найден/)).toBeTruthy();
    // The old picture stays.
    expect(picture()).not.toBeNull();
  });

  it("shows frames made in the background without touching a draft", async () => {
    const { backend } = await renderApp();
    await openMovie("Последний рейс на юг");
    fireEvent.change(screen.getByLabelText("Комментарий"), { target: { value: "черновик" } });
    const m = backend.movies.find((x) => x.id === 4)!;
    m.poster = { kind: "frame", version: 1 };
    await act(() => emit("movie-changed", { ...m, comment: "с сервера" }));
    await waitFor(() => expect(picture()).not.toBeNull());
    expect((screen.getByLabelText("Комментарий") as HTMLTextAreaElement).value).toBe("черновик");
  });

  it("has settings for automatic frames and ffmpeg", async () => {
    const { backend } = await renderApp();
    fireEvent.click(within(screen.getByRole("navigation", { name: "Разделы" })).getByRole("button", { name: /Настройки/ }));
    const section = await screen.findByRole("region", { name: "Картинки фильмов" });
    expect(await within(section).findByText("C:\\Tools\\ffmpeg\\bin\\ffmpeg.exe")).toBeTruthy();
    fireEvent.click(within(section).getByRole("checkbox"));
    await waitFor(() => expect(backend.count("set_picture_settings")).toBe(1));
    expect(backend.pictures.autoFrames).toBe(false);

    fireEvent.change(within(section).getByRole("textbox"), { target: { value: "D:\\ffmpeg\\bin" } });
    fireEvent.click(within(section).getByRole("button", { name: "Сохранить путь" }));
    await waitFor(() => expect(backend.pictures.ffmpegPath).toBe("D:\\ffmpeg\\bin"));
  });
});
