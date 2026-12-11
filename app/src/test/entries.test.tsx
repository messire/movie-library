// Issues #26 (browse by folder) and #27 (series as one card).
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Folder, Movie } from "../api";
import { browseFolders, collapseSeries, episodeInfo, seasonOfDir } from "../features/library/entries";
import { registerBuiltInLayouts } from "../layouts";
import { registerBuiltInThemes } from "../themes";
import { renderApp, sleep } from "./helpers";

registerBuiltInThemes();
registerBuiltInLayouts();

let next = 1;
const file = (path: string, o: Partial<Movie> = {}): Movie => {
  const fileName = path.split("\\").pop()!;
  return {
    id: next++, folderId: 1, path, fileName, extension: "mkv", size: 1024, sizeText: "1 КБ", missing: false, addedAt: 0,
    title: fileName.replace(/\.[^.]+$/, ""), year: null, rating: null, genres: [], comment: "", poster: null, ...o,
  };
};

describe("episode numbers in file names", () => {
  it.each([
    ["Show.Name.S01E02.1080p.mkv", { season: 1, episode: 2, name: "Show Name", weak: false }],
    ["Show - 2x05 - Title.avi", { season: 2, episode: 5, name: "Show", weak: false }],
    ["Шоу Серия 7.mp4", { season: null, episode: 7, name: "Шоу", weak: false }],
    ["Show E03.mkv", { season: null, episode: 3, name: "Show", weak: false }],
    ["001 Introduction.mp4", { season: null, episode: 1, name: "", weak: true, padded: true }],
    ["01. Тяжёлый люкс .2026.WEB-DLRip.avi", { season: null, episode: 1, name: "", weak: true, padded: true }],
  ])("%s", (name, want) => {
    expect(episodeInfo(name)).toMatchObject(want);
  });

  it("ignores titles that only look numeric", () => {
    expect(episodeInfo("1917.mkv")).toBeNull();
    expect(episodeInfo("Alien (1979).mkv")).toBeNull();
    expect(episodeInfo("The.Matrix.1999.1080p.mkv")).toBeNull();
  });

  it("recognises season folders", () => {
    expect(seasonOfDir("Season 2")).toBe(2);
    expect(seasonOfDir("Сезон 1")).toBe(1);
    expect(seasonOfDir("S03")).toBe(3);
    expect(seasonOfDir("2 сезон")).toBe(2);
    expect(seasonOfDir("Seasons")).toBeNull();
  });
});

describe("collapseSeries", () => {
  it("joins episodes across season folders into one entry, in order", () => {
    const list = [
      file("D:\\TV\\Show\\Season 2\\Show.S02E01.mkv"),
      file("D:\\TV\\Show\\Season 1\\Show.S01E02.mkv", { year: 2011 }),
      file("D:\\TV\\Show\\Season 1\\Show.S01E01.mkv", { year: 2010 }),
      file("D:\\Films\\Alien (1979).mkv"),
    ];
    const out = collapseSeries(list);
    expect(out).toHaveLength(2);
    const s = out[0];
    expect(s.id).toBeLessThan(0);
    expect(s.title).toBe("Show");
    expect(s.year).toBe(2010);
    expect(s.size).toBe(3 * 1024);
    expect(s.entry).toMatchObject({ kind: "series", count: 3, seasons: 2 });
    expect(s.entry!.episodes!.map((e) => e.fileName)).toEqual(["Show.S01E01.mkv", "Show.S01E02.mkv", "Show.S02E01.mkv"]);
    expect(out[1].title).toBe("Alien (1979)");
    // Same key, same id on the next run.
    expect(collapseSeries(list)[0].id).toBe(s.id);
  });

  it("joins numbered lessons of a folder and names them after the folder", () => {
    const out = collapseSeries([
      file("D:\\Курсы\\DDD\\001 Introduction.mp4"),
      file("D:\\Курсы\\DDD\\002 Distilled Summary.mp4"),
      file("D:\\Курсы\\DDD\\003 Conclusion.mp4"),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].title).toBe("DDD");
    expect(out[0].entry?.count).toBe(3);
  });

  it("leaves movies with numbers in their titles alone", () => {
    const list = [file("D:\\Films\\12 Angry Men.mkv"), file("D:\\Films\\2 Fast 2 Furious.mkv"), file("D:\\Films\\300.mkv")];
    expect(collapseSeries(list)).toEqual(list);
    // One episode is not a series.
    const one = [file("D:\\TV\\Show.S01E01.mkv")];
    expect(collapseSeries(one)).toEqual(one);
  });

  it("uses the details the user saved for the series", () => {
    const list = [file("D:\\TV\\Show.S01E01.mkv"), file("D:\\TV\\Show.S01E02.mkv")];
    const key = collapseSeries(list)[0].entry!.key!;
    const d = { key, title: "Моё шоу", year: 1999, rating: 9, genres: ["драма"], comment: "x" };
    expect(collapseSeries(list, new Map([[key, d]]))[0]).toMatchObject({ title: "Моё шоу", year: 1999, rating: 9, genres: ["драма"] });
  });
});

describe("browseFolders", () => {
  const folders: Folder[] = [{ id: 1, path: "D:\\Video", movieCount: 4 }];
  const list = [
    file("D:\\Video\\a.mkv"),
    file("D:\\Video\\Курсы\\b.mkv"),
    file("D:\\Video\\Курсы\\DDD\\c.mkv"),
    file("D:\\Video\\Фильмы\\d.mkv"),
  ];

  it("starts inside the only library folder: sub-folders with counts, then its own movies", () => {
    const v = browseFolders(list, folders, null);
    expect(v.crumbs.map((c) => c.label)).toEqual(["D:\\Video"]);
    expect(v.folders.map((f) => [f.title, f.entry?.count])).toEqual([
      ["Курсы", 2],
      ["Фильмы", 1],
    ]);
    expect(v.movies.map((m) => m.fileName)).toEqual(["a.mkv"]);
  });

  it("goes down a level", () => {
    const v = browseFolders(list, folders, { folderId: 1, subpath: "Курсы" });
    expect(v.crumbs.map((c) => c.label)).toEqual(["D:\\Video", "Курсы"]);
    expect(v.folders.map((f) => f.title)).toEqual(["DDD"]);
    expect(v.folders[0].path).toBe("D:\\Video\\Курсы\\DDD");
    expect(v.movies.map((m) => m.fileName)).toEqual(["b.mkv"]);
  });

  it("lists library folders at the top when there are several", () => {
    const two = [...folders, { id: 2, path: "E:\\More", movieCount: 0 }];
    const v = browseFolders(list, two, null);
    expect(v.crumbs.map((c) => c.label)).toEqual(["Все папки"]);
    expect(v.folders.map((f) => [f.title, f.entry?.count])).toEqual([
      ["D:\\Video", 4],
      ["E:\\More", 0],
    ]);
  });
});

// ---- in the app ------------------------------------------------------------------------------

const flush = () => act(() => sleep(30));

describe("browsing by folder in the app (#26)", () => {
  it("opens folders, goes back with the path, and searches the whole branch", async () => {
    await renderApp();
    fireEvent.change(await screen.findByRole("combobox", { name: "Группировка" }), { target: { value: "folder" } });
    const table = () => screen.getByRole("table", { name: "Фильмы" });
    // Two library folders: they are the top level.
    await within(await screen.findByRole("table", { name: "Фильмы" })).findByText("D:\\Фильмы");
    const path = () => screen.getByRole("navigation", { name: "Путь по папкам" });
    expect(table().querySelector(".group-row")).toBeNull();
    expect(within(path()).getByText("Все папки")).toBeTruthy();

    fireEvent.click(within(table()).getByText("D:\\Фильмы"));
    await within(table()).findByText("Классика");
    expect(within(table()).getByText("Курсы")).toBeTruthy();
    // Movies right in D:\Фильмы are listed; deeper ones are not.
    expect(within(table()).getByText("Северный ветер")).toBeTruthy();
    expect(within(table()).queryByText("Тихая гавань")).toBeNull();

    fireEvent.keyDown(within(table()).getByText("Классика").closest("tr")!, { key: "Enter" });
    await waitFor(() => expect(within(path()).getByText("Классика")).toBeTruthy());
    expect(within(table()).getByText("Тихая гавань")).toBeTruthy();

    fireEvent.click(within(path()).getByRole("button", { name: "D:\\Фильмы" }));
    await within(table()).findByText("Курсы");

    // A search lists matches of the whole branch, flat.
    fireEvent.change(screen.getByRole("searchbox", { name: "Поиск" }), { target: { value: "гавань" } });
    await waitFor(() => expect(within(table()).getByText("Тихая гавань")).toBeTruthy());
    expect(within(table()).queryByText("Курсы")).toBeNull();
  });
});

describe("series as one card in the app (#27)", () => {
  it("shows a series once, lists its episodes, plays one, and saves its details", async () => {
    const { backend } = await renderApp();
    fireEvent.change(await screen.findByRole("combobox", { name: "Группировка" }), { target: { value: "none" } });
    const table = () => screen.getByRole("table", { name: "Фильмы" });
    await within(await screen.findByRole("table", { name: "Фильмы" })).findByText("Тайны маяка");
    expect(within(table()).queryByText("Шторм")).toBeNull();
    expect(within(table()).getByText("Фотография")).toBeTruthy();

    fireEvent.click(within(table()).getByText("Тайны маяка"));
    const inspector = await screen.findByRole("complementary", { name: "Фильм" });
    const episodes = within(inspector).getByRole("region", { name: "Серии" });
    expect(within(episodes).getAllByRole("listitem")).toHaveLength(5);
    expect(within(inspector).getByText(/5 серий · 2 сезона/)).toBeTruthy();
    fireEvent.click(within(episodes).getByRole("button", { name: /S01E02/ }));
    await flush();
    const play = backend.calls.filter((c) => c.cmd === "open_movie");
    expect(play).toHaveLength(1);
    expect(backend.movies.find((m) => m.id === play[0].args.id)!.fileName).toBe("Тайны маяка S01E02 Шторм.mkv");

    fireEvent.click(within(inspector).getByRole("button", { name: "Смотреть с первой серии" }));
    await flush();
    expect(backend.movies.find((m) => m.id === backend.calls.filter((c) => c.cmd === "open_movie")[1].args.id)!.fileName).toBe(
      "Тайны маяка S01E01 Пилот.mkv",
    );

    fireEvent.change(within(inspector).getByLabelText("Название"), { target: { value: "Маяк" } });
    fireEvent.click(within(inspector).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(within(table()).getByText("Маяк")).toBeTruthy());
    expect(backend.series).toHaveLength(1);
    expect(backend.count("update_movie")).toBe(0);

    // Turned off: every episode is its own row again.
    fireEvent.click(screen.getByRole("checkbox", { name: "Сериалы одной карточкой" }));
    await waitFor(() => expect(within(table()).getByText("Шторм")).toBeTruthy());
    expect(within(table()).queryByText("Маяк")).toBeNull();
  });
});
