// Pure library logic: sorting, filtering, folder tree and collections built only from data the
// backend already returns. No I/O here, so every layout derives the same answers.
import type { Folder, Movie, MovieDetails } from "../../api";

export type SortKey = "title" | "year" | "rating" | "size" | "addedAt" | "genres" | "path";
export type SortDir = "asc" | "desc";
export interface SortState {
  key: SortKey;
  dir: SortDir;
}

export type Availability = "all" | "available" | "missing";

export interface FolderFilter {
  folderId: number;
  /** Sub-folder path relative to the library folder, "/"-separated; "" is the whole folder. */
  subpath: string;
}

export interface LibraryFilters {
  folder: FolderFilter | null;
  genre: string | null;
  availability: Availability;
}

export const NO_FILTERS: LibraryFilters = { folder: null, genre: null, availability: "all" };

export const DEFAULT_SORT: SortState = { key: "title", dir: "asc" };

const collator = new Intl.Collator("ru", { sensitivity: "base", numeric: true });

function compare(a: Movie, b: Movie, key: SortKey): number {
  switch (key) {
    case "title":
      return collator.compare(a.title, b.title);
    case "year":
      return (a.year ?? -Infinity) - (b.year ?? -Infinity);
    case "rating":
      return (a.rating ?? -Infinity) - (b.rating ?? -Infinity);
    case "size":
      return a.size - b.size;
    case "addedAt":
      return a.addedAt - b.addedAt;
    case "genres":
      return collator.compare(a.genres.join(", "), b.genres.join(", "));
    case "path":
      return collator.compare(a.path, b.path);
  }
}

export function sortMovies(movies: Movie[], sort: SortState): Movie[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...movies].sort((a, b) => sign * compare(a, b, sort.key) || collator.compare(a.title, b.title) || a.id - b.id);
}

const splitPath = (p: string) => p.split(/[\\/]+/).filter(Boolean);

/** The movie's directory relative to its library folder, as "/"-separated segments. */
export function relativeDir(movie: Movie, folders: Folder[]): string[] {
  const folder = folders.find((f) => f.id === movie.folderId);
  const dir = splitPath(movie.path).slice(0, -1);
  if (!folder) return [];
  const root = splitPath(folder.path);
  const same = root.every((seg, i) => dir[i] !== undefined && dir[i].toLowerCase() === seg.toLowerCase());
  return same ? dir.slice(root.length) : [];
}

export function matchesFilters(movie: Movie, filters: LibraryFilters, folders: Folder[]): boolean {
  if (filters.availability === "missing" && !movie.missing) return false;
  if (filters.availability === "available" && movie.missing) return false;
  if (filters.genre && !movie.genres.some((g) => g.toLowerCase() === filters.genre!.toLowerCase())) return false;
  if (filters.folder) {
    if (movie.folderId !== filters.folder.folderId) return false;
    const want = filters.folder.subpath ? filters.folder.subpath.split("/") : [];
    const have = relativeDir(movie, folders);
    if (!want.every((seg, i) => have[i]?.toLowerCase() === seg.toLowerCase())) return false;
  }
  return true;
}

export function hasFilters(f: LibraryFilters) {
  return f.folder !== null || f.genre !== null || f.availability !== "all";
}

export function genresOf(movies: Movie[]): { name: string; count: number }[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const m of movies) {
    for (const g of m.genres) {
      const k = g.toLowerCase();
      const e = counts.get(k);
      if (e) e.count++;
      else counts.set(k, { name: g, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || collator.compare(a.name, b.name));
}

/** How the list is grouped (#25), or browsed by folder (#26). */
export type GroupBy = "none" | "year" | "genre" | "folder";

export interface MovieGroup {
  /** Stable id, for collapsed state and React keys. */
  key: string;
  label: string;
  movies: Movie[];
}

export const NO_YEAR = "Год не указан";
export const NO_GENRE = "Без жанра";

/**
 * Splits an already sorted list into groups; the order inside a group is the list's order.
 * Years go newest first with movies without a year last. Genres go alphabetically, a movie with
 * several genres is in each of them, and movies without genres come last.
 */
export function groupMovies(movies: Movie[], by: GroupBy): MovieGroup[] {
  if (by === "none" || by === "folder") return [{ key: "all", label: "", movies }];
  const groups = new Map<string, MovieGroup>();
  const add = (key: string, label: string, m: Movie) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, label, movies: [] }));
    g.movies.push(m);
  };
  for (const m of movies) {
    if (by === "year") {
      if (m.year === null) add("year:none", NO_YEAR, m);
      else add(`year:${m.year}`, String(m.year), m);
    } else if (!m.genres.length) {
      add("genre:none", NO_GENRE, m);
    } else {
      const seen = new Set<string>();
      for (const g of m.genres) {
        const k = g.trim().toLowerCase();
        if (!k || seen.has(k)) continue;
        seen.add(k);
        add(`genre:${k}`, g.trim(), m);
      }
    }
  }
  const last = by === "year" ? "year:none" : "genre:none";
  return [...groups.values()].sort((a, b) => {
    if (a.key === last || b.key === last) return a.key === last ? 1 : -1;
    return by === "year" ? Number(b.label) - Number(a.label) : collator.compare(a.label, b.label);
  });
}

export interface FolderNode {
  key: string;
  label: string;
  filter: FolderFilter;
  /** Movies in this folder and everything below it (of the currently listed movies). */
  count: number;
  missing: boolean;
  children: FolderNode[];
}

/** Library folders with their sub-folders, built from the paths of the listed movies. */
export function folderTree(folders: Folder[], movies: Movie[]): FolderNode[] {
  return folders.map((f) => {
    const root: FolderNode = {
      key: `${f.id}:`,
      label: f.path,
      filter: { folderId: f.id, subpath: "" },
      count: 0,
      missing: false,
      children: [],
    };
    for (const m of movies) {
      if (m.folderId !== f.id) continue;
      root.count++;
      let node = root;
      const segs = relativeDir(m, folders);
      segs.forEach((seg, i) => {
        const subpath = segs.slice(0, i + 1).join("/");
        let child = node.children.find((c) => c.filter.subpath.toLowerCase() === subpath.toLowerCase());
        if (!child) {
          child = { key: `${f.id}:${subpath}`, label: seg, filter: { folderId: f.id, subpath }, count: 0, missing: false, children: [] };
          node.children.push(child);
        }
        child.count++;
        node = child;
      });
    }
    const sortTree = (n: FolderNode) => {
      n.children.sort((a, b) => collator.compare(a.label, b.label));
      n.children.forEach(sortTree);
    };
    sortTree(root);
    return root;
  });
}

export interface Collection {
  id: string;
  title: string;
  movies: Movie[];
  /** What selecting "show all" applies in the full catalog. */
  catalog: { sort?: SortState; filters?: Partial<LibraryFilters> };
}

/** Dashboard collections from existing fields only: added time, rating and genres. */
export function collections(movies: Movie[], limit = 12): Collection[] {
  const available = movies.filter((m) => !m.missing);
  const out: Collection[] = [];
  const recent = sortMovies(available, { key: "addedAt", dir: "desc" }).slice(0, limit);
  if (recent.length) {
    out.push({ id: "recent", title: "Недавно добавленные", movies: recent, catalog: { sort: { key: "addedAt", dir: "desc" } } });
  }
  const rated = sortMovies(
    available.filter((m) => m.rating !== null && m.rating >= 7),
    { key: "rating", dir: "desc" },
  ).slice(0, limit);
  if (rated.length) {
    out.push({ id: "top", title: "Высоко оценённые", movies: rated, catalog: { sort: { key: "rating", dir: "desc" } } });
  }
  for (const g of genresOf(available).slice(0, 4)) {
    const list = available.filter((m) => m.genres.some((x) => x.toLowerCase() === g.name.toLowerCase()));
    out.push({
      id: `genre:${g.name.toLowerCase()}`,
      title: g.name,
      movies: sortMovies(list, { key: "rating", dir: "desc" }).slice(0, limit),
      catalog: { filters: { genre: g.name } },
    });
  }
  return out;
}

/** Index of a random available movie, or null. `rand` is injectable for tests. */
export function pickRandom(movies: Movie[], rand: () => number = Math.random): Movie | null {
  const available = movies.filter((m) => !m.missing);
  if (!available.length) return null;
  return available[Math.min(available.length - 1, Math.floor(rand() * available.length))];
}

/** Editor fields as typed, before validation. */
export interface MovieDraft {
  title: string;
  year: string;
  rating: string;
  genres: string;
  comment: string;
}

export const draftFromMovie = (m: Movie): MovieDraft => ({
  title: m.title,
  year: m.year?.toString() ?? "",
  rating: m.rating?.toString() ?? "",
  genres: m.genres.join(", "),
  comment: m.comment,
});

export function sameDraft(a: MovieDraft, b: MovieDraft) {
  return a.title === b.title && a.year === b.year && a.rating === b.rating && a.genres === b.genres && a.comment === b.comment;
}

export interface DraftCheck {
  yearValid: boolean;
  titleValid: boolean;
  details: MovieDetails | null;
}

export function checkDraft(d: MovieDraft): DraftCheck {
  const yearNumber = d.year.trim() === "" ? null : Number(d.year);
  const yearValid = yearNumber === null || (Number.isInteger(yearNumber) && yearNumber >= 1880 && yearNumber <= 2100);
  const titleValid = d.title.trim() !== "";
  return {
    yearValid,
    titleValid,
    details:
      yearValid && titleValid
        ? {
            title: d.title.trim(),
            year: yearNumber,
            rating: d.rating === "" ? null : Number(d.rating),
            genres: d.genres
              .split(",")
              .map((g) => g.trim())
              .filter(Boolean),
            comment: d.comment,
          }
        : null,
  };
}
