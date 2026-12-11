// Issue #25: grouping the library by year and by genre.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Movie } from "../api";
import { groupMovies, NO_GENRE, NO_YEAR } from "../features/library/model";
import { registerBuiltInLayouts } from "../layouts";
import { registerBuiltInThemes } from "../themes";
import { renderApp } from "./helpers";

registerBuiltInThemes();
registerBuiltInLayouts();

const movie = (id: number, year: number | null, genres: string[]): Movie => ({
  id, folderId: 1, path: `D:\\f\\${id}.mkv`, fileName: `${id}.mkv`, extension: "mkv", size: 1, sizeText: "1 Б",
  missing: false, addedAt: 0, title: `M${id}`, year, rating: null, genres, comment: "", poster: null,
});

describe("groupMovies", () => {
  const list = [movie(1, 2001, ["Драма"]), movie(2, null, []), movie(3, 2020, ["драма", "Комедия"]), movie(4, 2001, ["комедия"])];

  it("groups by year, newest first, unknown year last, keeping the list order inside", () => {
    const g = groupMovies(list, "year");
    expect(g.map((x) => x.label)).toEqual(["2020", "2001", NO_YEAR]);
    expect(g[1].movies.map((m) => m.id)).toEqual([1, 4]);
  });

  it("groups by genre alphabetically, case-insensitively, a movie in each of its genres", () => {
    const g = groupMovies(list, "genre");
    expect(g.map((x) => x.label)).toEqual(["Драма", "Комедия", NO_GENRE]);
    expect(g[0].movies.map((m) => m.id)).toEqual([1, 3]);
    expect(g[1].movies.map((m) => m.id)).toEqual([3, 4]);
    expect(g[2].movies.map((m) => m.id)).toEqual([2]);
  });

  it("is one group when not grouping", () => {
    expect(groupMovies(list, "none")).toHaveLength(1);
    expect(groupMovies([], "year")).toEqual([]);
  });
});

describe("grouping in the app (#25)", () => {
  it("shows group headers in the table, collapses them, and works with search", async () => {
    await renderApp();
    const select = await screen.findByRole("combobox", { name: "Группировка" });
    fireEvent.change(select, { target: { value: "year" } });
    const table = screen.getByRole("table", { name: "Фильмы" });
    const toggle = await within(table).findByRole("button", { name: /^2019/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(table).getByText("Северный ветер")).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(table).queryByText("Северный ветер")).toBeNull();

    fireEvent.change(select, { target: { value: "genre" } });
    // "Тихая гавань" is a drama and a melodrama: it is in both groups.
    await waitFor(() => expect(within(table).getAllByText("Тихая гавань")).toHaveLength(2));
    expect(within(table).getByRole("button", { name: /^Без жанра/ })).toBeTruthy();

    fireEvent.change(screen.getByRole("searchbox", { name: "Поиск" }), { target: { value: "гавань" } });
    await waitFor(() => expect(within(table).queryByText("Северный ветер")).toBeNull());
    const headers = within(table).getAllByRole("button", { name: /\d+$/ }).filter((b) => b.className.includes("group-toggle"));
    expect(headers.map((h) => h.textContent)).toEqual(["драма1", "мелодрама1"]);

    fireEvent.change(select, { target: { value: "none" } });
    await waitFor(() => expect(within(table).queryAllByRole("button", { name: /^драма/ })).toHaveLength(0));
  });
});
