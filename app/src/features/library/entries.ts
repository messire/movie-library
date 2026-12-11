// List entries that are not single movies: folders when browsing by folder (#26) and series
// collapsed into one card (#27). Both are shown as `Movie` objects with an `entry` field, so
// grids, tables, keyboard handling and the inspector work on them unchanged. Pure functions.
import type { Folder, Movie, SeriesDetails } from "../../api";
import { formatBytes } from "../../format";
import type { FolderFilter } from "./model";

const collator = new Intl.Collator("ru", { sensitivity: "base", numeric: true });

/** Stable negative id for an entry (real movie ids are positive), from its key. */
export function entryId(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return -((h >>> 0) % 2_000_000_000) - 1;
}

const segments = (p: string) => p.split(/[\\/]+/).filter(Boolean);
const sep = (p: string) => (p.includes("\\") ? "\\" : "/");

// ---- series (#27) ---------------------------------------------------------------------------

export interface EpisodeInfo {
  season: number | null;
  episode: number;
  /** Series name from the file name (before SxxEyy), "" when the name has none. */
  name: string;
  /** Only a leading number ("01 Title"): counts only with enough such files in the folder. */
  weak: boolean;
  /** The number was zero-padded ("01", "001"). */
  padded: boolean;
}

const stem = (fileName: string) => fileName.replace(/\.[^.]+$/, "");
const clean = (s: string) =>
  s
    .replace(/[._]+/g, " ")
    .replace(/[\s\-–—([]+$/g, "")
    .replace(/^[\s\-–—)\]]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Episode numbering in a file name, or null. */
export function episodeInfo(fileName: string): EpisodeInfo | null {
  const s = stem(fileName);
  let m = s.match(/^(.*?)(?:^|[\s._\-[(])S(\d{1,2})[\s._-]?E(\d{1,3})(?!\d)/i);
  if (m) return { season: Number(m[2]), episode: Number(m[3]), name: clean(m[1]), weak: false, padded: true };
  m = s.match(/^(.*?)(?:^|[\s._\-[(])(\d{1,2})x(\d{2,3})(?!\d)/i);
  if (m) return { season: Number(m[2]), episode: Number(m[3]), name: clean(m[1]), weak: false, padded: true };
  m = s.match(/^(.*?)(?:^|[\s._\-[(])(?:серия|эпизод|episode|ep|e)[\s._-]*(\d{1,3})(?!\d)/i);
  if (m) return { season: null, episode: Number(m[2]), name: clean(m[1]), weak: false, padded: m[2].startsWith("0") };
  m = s.match(/^(\d{1,3})(?:[\s._)\-]|$)/);
  if (m) return { season: null, episode: Number(m[1]), name: "", weak: true, padded: m[1].length > 1 && m[1].startsWith("0") };
  return null;
}

/** Season number of a season folder ("Season 2", "Сезон 1", "S03", "2 сезон"), or null. */
export function seasonOfDir(name: string): number | null {
  const m =
    name.match(/^(?:season|сезон|s)[\s._-]*(\d{1,2})$/i) ??
    name.match(/^(\d{1,2})[\s._-]*(?:season|сезон)$/i);
  return m ? Number(m[1]) : null;
}

export interface EntryInfo {
  kind: "folder" | "series";
  /** Videos inside (a folder's whole branch, a series' episodes). */
  count: number;
  /** Folder: where opening it leads. */
  filter?: FolderFilter;
  /** Series: its key, episodes in order and the number of seasons. */
  key?: string;
  episodes?: Movie[];
  seasons?: number;
}

interface Candidate {
  movie: Movie;
  info: EpisodeInfo;
  /** Folder that holds the series (the parent of a season folder). */
  home: string[];
  dirSeason: number | null;
}

function pickPoster(list: Movie[]): Pick<Movie, "poster" | "posterUrl"> {
  const m = list.find((x) => x.posterUrl) ?? list[0];
  return { poster: m?.poster ?? null, posterUrl: m?.posterUrl ?? null };
}

/**
 * Collapses episodes into series entries. A series is two or more episodes in one folder (or in
 * season folders of one folder) with the same series name. Files numbered only by a leading
 * number ("01 Intro") count when there are at least three in the folder, or two zero-padded ones,
 * and the numbers do not jump around (so "12 Angry Men" next to "2 Fast 2 Furious" stays two
 * movies). Returns the list with each series in place of its first episode.
 */
export function collapseSeries(movies: Movie[], details: ReadonlyMap<string, SeriesDetails> = new Map()): Movie[] {
  const byKey = new Map<string, Candidate[]>();
  for (const movie of movies) {
    const info = episodeInfo(movie.fileName);
    if (!info) continue;
    const dir = segments(movie.path).slice(0, -1);
    const dirSeason = seasonOfDir(dir[dir.length - 1] ?? "");
    const home = dirSeason !== null && dir.length > 1 ? dir.slice(0, -1) : dir;
    const key = `${home.join("/").toLowerCase()}|${info.name.toLowerCase()}`;
    let list = byKey.get(key);
    if (!list) byKey.set(key, (list = []));
    list.push({ movie, info, home, dirSeason });
  }

  const seriesOf = new Map<number, { key: string; list: Candidate[] }>();
  for (const [key, list] of byKey) {
    if (list.length < 2) continue;
    if (list.every((c) => c.info.weak)) {
      const nums = [...new Set(list.map((c) => c.info.episode))].sort((a, b) => a - b);
      const padded = list.filter((c) => c.info.padded).length;
      const enough = list.length >= 3 || padded >= 2;
      const steady = nums[nums.length - 1] - nums[0] + 1 <= Math.max(nums.length * 2, nums.length + 2);
      if (!enough || !steady || nums[0] > 2) continue;
    }
    for (const c of list) seriesOf.set(c.movie.id, { key, list });
  }
  if (!seriesOf.size) return movies;

  const out: Movie[] = [];
  const done = new Set<string>();
  for (const m of movies) {
    const s = seriesOf.get(m.id);
    if (!s) {
      out.push(m);
      continue;
    }
    if (done.has(s.key)) continue;
    done.add(s.key);
    out.push(seriesEntry(s.key, s.list, details.get(s.key)));
  }
  return out;
}

function seriesEntry(key: string, list: Candidate[], d: SeriesDetails | undefined): Movie {
  const season = (c: Candidate) => c.info.season ?? c.dirSeason ?? 1;
  const ordered = [...list].sort(
    (a, b) => season(a) - season(b) || a.info.episode - b.info.episode || collator.compare(a.movie.fileName, b.movie.fileName),
  );
  const episodes = ordered.map((c) => c.movie);
  const home = list[0].home;
  const dirPath = segments(list[0].movie.path).slice(0, -1);
  const homePath = home.length ? list[0].movie.path.split(/[\\/]+/).slice(0, home.length).join(sep(list[0].movie.path)) : "";
  const name = list[0].info.name || home[home.length - 1] || dirPath[dirPath.length - 1] || "Сериал";
  const years = episodes.map((e) => e.year).filter((y): y is number => y !== null);
  const genres = new Map<string, string>();
  for (const e of episodes) for (const g of e.genres) if (!genres.has(g.toLowerCase())) genres.set(g.toLowerCase(), g);
  const first = episodes[0];
  return {
    id: entryId(`series:${key}`),
    folderId: first.folderId,
    path: homePath,
    fileName: name,
    extension: "",
    size: episodes.reduce((n, e) => n + e.size, 0),
    sizeText: formatBytes(episodes.reduce((n, e) => n + e.size, 0)),
    missing: episodes.every((e) => e.missing),
    addedAt: Math.max(...episodes.map((e) => e.addedAt)),
    title: d?.title || clean(name),
    year: d ? d.year : years.length ? Math.min(...years) : null,
    rating: d ? d.rating : null,
    genres: d ? d.genres : [...genres.values()],
    comment: d?.comment ?? "",
    ...pickPoster(episodes),
    entry: { kind: "series", key, count: episodes.length, episodes, seasons: new Set(list.map(season)).size },
  };
}

// ---- folders (#26) --------------------------------------------------------------------------

export interface Crumb {
  label: string;
  /** null: all library folders. */
  filter: FolderFilter | null;
}

export interface FolderView {
  /** Where the user is; the last crumb is the current folder. */
  crumbs: Crumb[];
  /** Folder entries (library folders at the top level, sub-folders inside one). */
  folders: Movie[];
  /** Movies directly in the current folder. */
  movies: Movie[];
}

const relDir = (m: Movie, root: string[]) => {
  const dir = segments(m.path).slice(0, -1);
  const same = root.every((seg, i) => dir[i]?.toLowerCase() === seg.toLowerCase());
  return same ? dir.slice(root.length) : null;
};

function folderEntry(key: string, label: string, path: string, filter: FolderFilter, inside: Movie[]): Movie {
  return {
    id: entryId(`folder:${key}`),
    folderId: filter.folderId,
    path,
    fileName: label,
    extension: "",
    size: inside.reduce((n, m) => n + m.size, 0),
    sizeText: formatBytes(inside.reduce((n, m) => n + m.size, 0)),
    missing: false,
    addedAt: Math.max(0, ...inside.map((m) => m.addedAt)),
    title: label,
    year: null,
    rating: null,
    genres: [],
    comment: "",
    ...pickPoster(inside),
    entry: { kind: "folder", count: inside.length, filter },
  };
}

/**
 * The folder hierarchy at `at`: sub-folders as entries (with the number of videos in each
 * branch) and the movies directly inside. With one library folder the top level is that folder.
 */
export function browseFolders(movies: Movie[], folders: Folder[], at: FolderFilter | null): FolderView {
  const top: Crumb = { label: "Все папки", filter: null };
  const current = at ?? (folders.length === 1 ? { folderId: folders[0].id, subpath: "" } : null);
  if (!current) {
    return {
      crumbs: [top],
      folders: folders.map((f) =>
        folderEntry(`${f.id}:`, f.path, f.path, { folderId: f.id, subpath: "" }, movies.filter((m) => m.folderId === f.id)),
      ),
      movies: [],
    };
  }
  const folder = folders.find((f) => f.id === current.folderId);
  if (!folder) return { crumbs: [top], folders: [], movies: [] };
  const root = segments(folder.path);
  const want = current.subpath ? current.subpath.split("/") : [];
  const crumbs: Crumb[] = folders.length > 1 ? [top] : [];
  crumbs.push({ label: folder.path, filter: { folderId: folder.id, subpath: "" } });
  want.forEach((seg, i) => crumbs.push({ label: seg, filter: { folderId: folder.id, subpath: want.slice(0, i + 1).join("/") } }));

  const children = new Map<string, { label: string; inside: Movie[] }>();
  const here: Movie[] = [];
  for (const m of movies) {
    if (m.folderId !== folder.id) continue;
    const rel = relDir(m, root);
    if (!rel || !want.every((seg, i) => rel[i]?.toLowerCase() === seg.toLowerCase())) continue;
    if (rel.length === want.length) {
      here.push(m);
      continue;
    }
    const name = rel[want.length];
    const k = name.toLowerCase();
    let c = children.get(k);
    if (!c) children.set(k, (c = { label: name, inside: [] }));
    c.inside.push(m);
  }
  const s = sep(folder.path);
  const base = [folder.path.replace(/[\\/]+$/, ""), ...want].join(s);
  const sub = [...children.values()]
    .sort((a, b) => collator.compare(a.label, b.label))
    .map((c) => {
      const subpath = [...want, c.label].join("/");
      return folderEntry(`${folder.id}:${subpath.toLowerCase()}`, c.label, `${base}${s}${c.label}`, { folderId: folder.id, subpath }, c.inside);
    });
  return { crumbs, folders: sub, movies: here };
}
