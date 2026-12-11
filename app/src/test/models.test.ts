import { describe, expect, it } from "vitest";
import type { Download, Folder, Movie } from "../api";
import { newlyCompleted, summarize, toViewModel } from "../features/downloads/model";
import { checkDraft, collections, folderTree, matchesFilters, NO_FILTERS, pickRandom, sortMovies } from "../features/library/model";

const movie = (o: Partial<Movie>): Movie => ({
  id: 1, folderId: 1, path: "D:\\Films\\a.mkv", fileName: "a.mkv", extension: "mkv", size: 1, sizeText: "1 Б",
  missing: false, addedAt: 0, title: "A", year: null, rating: null, genres: [], comment: "", poster: null, ...o,
});
const dl = (o: Partial<Download>): Download => ({
  id: 1, kind: "http", source: "https://x/a", dir: "", name: "a", path: null, status: "running", total: null,
  downloaded: 0, error: null, addedAt: 0, finishedAt: null, speed: 0, connections: 0, ...o,
});

describe("download view model", () => {
  it("says unknown instead of zero before the first measurement", () => {
    const vm = toViewModel(dl({ status: "running", total: 100, downloaded: 0, speed: 0 }));
    expect(vm.speedText).toBeNull();
    expect(vm.etaText).toBeNull();
    expect(vm.percent).toBe(0);
  });
  it("marks torrents without a total as looking for metadata, indeterminate", () => {
    const vm = toViewModel(dl({ kind: "torrent", total: null }));
    expect(vm.state).toBe("metadata");
    expect(vm.percent).toBeNull();
    expect(vm.indeterminate).toBe(true);
  });
  it("shows completed torrents as seeding and failed ones as retryable", () => {
    expect(toViewModel(dl({ kind: "torrent", status: "completed" })).state).toBe("seeding");
    const failed = toViewModel(dl({ status: "failed", error: "404" }));
    expect(failed.canResume && failed.resumeLabel).toBe("Повторить");
  });
  it("summarizes each download once and keeps unknown totals unknown", () => {
    const a = dl({ id: 1, total: 100, downloaded: 50, speed: 10 });
    const s = summarize([a, a, dl({ id: 2, status: "queued", total: null })]);
    expect(s.total).toBe(2);
    expect(s.running).toBe(1);
    expect(s.percent).toBeNull();
    expect(summarize([a]).percent).toBe(50);
  });
  it("reports completions only for observed transitions", () => {
    const list = [dl({ id: 1, status: "completed" })];
    expect(newlyCompleted(null, list)).toEqual([]);
    expect(newlyCompleted(new Map([[1, "completed"]]), list)).toEqual([]);
    expect(newlyCompleted(new Map([[1, "running"]]), list)).toHaveLength(1);
    expect(newlyCompleted(new Map(), list)).toEqual([]);
  });
});

describe("library model", () => {
  const folders: Folder[] = [{ id: 1, path: "D:\\Films", movieCount: 3 }];
  const movies = [
    movie({ id: 1, title: "Б", rating: 9, path: "D:\\Films\\Old\\b.mkv", genres: ["Драма"], addedAt: 3 }),
    movie({ id: 2, title: "а", rating: null, path: "D:\\Films\\a.mkv", addedAt: 2 }),
    movie({ id: 3, title: "В", rating: 7, path: "D:\\Films\\Old\\Sub\\c.mkv", missing: true, genres: ["драма"], addedAt: 1 }),
  ];
  it("sorts by title with the Russian collation and puts unknown ratings last when descending", () => {
    expect(sortMovies(movies, { key: "title", dir: "asc" }).map((m) => m.id)).toEqual([2, 1, 3]);
    expect(sortMovies(movies, { key: "rating", dir: "desc" }).map((m) => m.id)).toEqual([1, 3, 2]);
  });
  it("filters by sub-folder, genre and availability", () => {
    const f = (o: Partial<typeof NO_FILTERS>) => movies.filter((m) => matchesFilters(m, { ...NO_FILTERS, ...o }, folders)).map((m) => m.id);
    expect(f({ folder: { folderId: 1, subpath: "Old" } })).toEqual([1, 3]);
    expect(f({ folder: { folderId: 1, subpath: "Old/Sub" } })).toEqual([3]);
    expect(f({ genre: "ДРАМА" })).toEqual([1, 3]);
    expect(f({ availability: "missing" })).toEqual([3]);
  });
  it("builds the folder tree from movie paths", () => {
    const [root] = folderTree(folders, movies);
    expect(root.count).toBe(3);
    expect(root.children.map((c) => [c.label, c.count])).toEqual([["Old", 2]]);
    expect(root.children[0].children[0].filter.subpath).toBe("Old/Sub");
  });
  it("builds collections from existing data only and skips missing files", () => {
    const c = collections(movies);
    expect(c.find((x) => x.id === "recent")!.movies.map((m) => m.id)).toEqual([1, 2]);
    expect(c.find((x) => x.id === "top")!.movies.map((m) => m.id)).toEqual([1]);
    expect(pickRandom(movies, () => 0.99)!.missing).toBe(false);
    expect(pickRandom([movies[2]])).toBeNull();
  });
  it("validates the editor draft like before", () => {
    expect(checkDraft({ title: " ", year: "", rating: "", genres: "", comment: "" }).details).toBeNull();
    expect(checkDraft({ title: "X", year: "1700", rating: "", genres: "", comment: "" }).yearValid).toBe(false);
    expect(checkDraft({ title: " X ", year: "2001", rating: "8", genres: "a, ,b", comment: "c" }).details).toEqual({
      title: "X", year: 2001, rating: 8, genres: ["a", "b"], comment: "c",
    });
  });
});
