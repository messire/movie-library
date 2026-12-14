// In-memory stand-in for the Tauri backend: used by tests, the browser demo build
// ("npm run demo") and the screenshot matrix. It is a MOCK: it checks the UI against the same
// command names and payloads, not the real Rust engine.
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import type { Download, DownloadSettings, Folder, Movie, MovieDetails, PictureSettings, SeriesDetails, UpdateChannel, UpdateInfo, UpdateSettings } from "../api";

export type Fixture = "demo" | "empty" | "large";

export interface MockCall {
  cmd: string;
  args: Record<string, unknown>;
}

export interface MockBackend {
  calls: MockCall[];
  movies: Movie[];
  folders: Folder[];
  downloads: Download[];
  settings: DownloadSettings;
  pictures: PictureSettings & { ffmpeg: string | null };
  series: SeriesDetails[];
  /**
   * App updates: the installed version, settings, and the version each channel's manifest
   * announces (null: nothing published). `checkError` makes the next checks fail.
   */
  updates: UpdateSettings & {
    currentVersion: string;
    enabled: boolean;
    manifests: Record<UpdateChannel, string | null>;
    checkError: string | null;
  };
  /** Dialog answers: what `ask` returns and what `open` picks. */
  dialog: { ask: boolean; open: string | string[] | null };
  /** Moves time forward for progressing downloads (seconds). */
  tick: (seconds: number) => void;
  count: (cmd: string) => number;
  emitLibraryChanged: (added: number) => Promise<void>;
  /**
   * Test control for in-flight requests: the following calls of `cmd` wait until `release()`
   * (then run normally) or `fail(message)` (then reject). `pending` counts the waiting calls.
   */
  hold: (cmd: string) => Gate;
}

export interface Gate {
  release: () => void;
  fail: (message: string) => void;
  readonly pending: number;
}

const GB = 1024 ** 3;
const MB = 1024 ** 2;

const TITLES: [string, number | null, number | null, string[], string][] = [
  ["Северный ветер", 2019, 8, ["драма"], "Смотрели всей семьёй."],
  ["Тихая гавань", 2011, 7, ["драма", "мелодрама"], ""],
  ["Город под дождём", 1998, 9, ["нуар", "детектив"], "Пересмотреть зимой."],
  ["Последний рейс на юг", 2005, 6, ["приключения"], ""],
  ["Механическое сердце", 2021, 8, ["фантастика"], ""],
  ["Звёздная пыль над пустыней", 2016, 7, ["фантастика", "приключения"], ""],
  ["Шёпот старого дома", 2014, 5, ["ужасы"], ""],
  ["Капитан туманного залива", 1987, 8, ["приключения"], "Любимый с детства."],
  ["Лето в Калиновке", 2009, 7, ["комедия"], ""],
  ["Неоновый квартал", 2023, 6, ["фантастика", "боевик"], ""],
  ["Хроники забытого королевства: Часть вторая, в которой всё только начинается", 2013, 8, ["фэнтези", "приключения"], "Очень длинное название для проверки вёрстки."],
  ["Сад камней", 2002, 9, ["драма"], ""],
  ["Скорый поезд", 1979, 7, ["комедия"], ""],
  ["Глубина", 2018, null, [], ""],
  ["Птицы над рекой", 2020, 8, ["документальный"], ""],
  ["Ночной сеанс", 1995, 7, ["нуар"], ""],
  ["Пятый элемент таблицы", 2010, 4, ["комедия"], ""],
  ["Остров сокровищ Корсара", 1991, 8, ["приключения"], ""],
  ["Солнечный город", 2024, 7, ["фантастика", "драма"], ""],
  ["Кассета № 7", 1989, 6, ["триллер"], ""],
];

function makeMovies(fixture: Fixture): { folders: Folder[]; movies: Movie[] } {
  if (fixture === "empty") return { folders: [], movies: [] };
  const folders: Folder[] = [
    { id: 1, path: "D:\\Фильмы", movieCount: 0 },
    { id: 2, path: "E:\\Архив\\Очень длинный путь к папке с семейными фильмами и записями", movieCount: 0 },
  ];
  const subdirs = ["", "Классика", "Классика\\СССР", "Новинки", "Сериалы\\Сезон 1"];
  const n = fixture === "large" ? 600 : TITLES.length;
  const movies: Movie[] = [];
  const base = 1_765_000_000;
  for (let i = 0; i < n; i++) {
    const [t, year, rating, genres, comment] = TITLES[i % TITLES.length];
    const title = i < TITLES.length ? t : `${t} (${Math.floor(i / TITLES.length) + 1})`;
    const folder = folders[i % 5 === 4 ? 1 : 0];
    const sub = subdirs[i % subdirs.length];
    const fileName = `${title.replace(/[:]/g, "")} ${year ?? ""}.mkv`.replace("  ", " ");
    const size = Math.round((0.7 + ((i * 37) % 90) / 10) * GB);
    movies.push({
      id: i + 1,
      folderId: folder.id,
      path: [folder.path, sub, fileName].filter(Boolean).join("\\"),
      fileName,
      extension: "mkv",
      size,
      sizeText: `${(size / GB).toFixed(1)} ГБ`,
      missing: i === 6,
      addedAt: base - i * 86_400 * 3,
      title,
      year,
      rating,
      genres,
      comment,
      // Most movies already have a frame; some wait for one (placeholder).
      poster: i % 4 === 3 ? null : { kind: i === 0 ? "custom" : "frame", version: 1 },
    });
  }
  // A series in season folders and a numbered course: shown as one card each (#27).
  const episodes: [string, string, string][] = [
    ["Сериалы\\Тайны маяка\\Сезон 1", "Тайны маяка S01E01 Пилот.mkv", "Пилот"],
    ["Сериалы\\Тайны маяка\\Сезон 1", "Тайны маяка S01E02 Шторм.mkv", "Шторм"],
    ["Сериалы\\Тайны маяка\\Сезон 1", "Тайны маяка S01E03 Огни.mkv", "Огни"],
    ["Сериалы\\Тайны маяка\\Сезон 2", "Тайны маяка S02E01 Возвращение.mkv", "Возвращение"],
    ["Сериалы\\Тайны маяка\\Сезон 2", "Тайны маяка S02E02 Туман.mkv", "Туман"],
    ["Курсы\\Фотография", "01 Введение.mp4", "Введение"],
    ["Курсы\\Фотография", "02 Свет.mp4", "Свет"],
    ["Курсы\\Фотография", "03 Композиция.mp4", "Композиция"],
  ];
  if (fixture === "demo") {
    episodes.forEach(([dir, fileName, title], k) => {
      const id = n + k + 1;
      const size = Math.round((0.3 + k / 10) * GB);
      movies.push({
        id,
        folderId: 1,
        path: `${folders[0].path}\\${dir}\\${fileName}`,
        fileName,
        extension: fileName.split(".").pop()!,
        size,
        sizeText: `${(size / GB).toFixed(1)} ГБ`,
        missing: false,
        addedAt: base - 400_000 - k * 3600,
        title,
        year: k < 5 ? 2022 : null,
        rating: null,
        genres: k < 5 ? ["детектив"] : [],
        comment: "",
        poster: { kind: "frame", version: 1 },
      });
    });
  }
  for (const f of folders) f.movieCount = movies.filter((m) => m.folderId === f.id).length;
  return { folders, movies };
}

function makeDownloads(fixture: Fixture): Download[] {
  if (fixture === "empty") return [];
  const now = 1_765_100_000;
  const d = (o: Partial<Download> & Pick<Download, "id" | "status">): Download => ({
    kind: "http",
    source: "https://example.org/files/video.mkv",
    dir: "C:\\Users\\user\\Downloads",
    name: null,
    path: null,
    total: null,
    downloaded: 0,
    error: null,
    addedAt: now,
    finishedAt: null,
    speed: 0,
    connections: 0,
    ...o,
  });
  const list = [
    d({ id: 1, status: "running", name: "Механическое сердце 2021.mkv", total: 4.2 * GB, downloaded: 1.7 * GB, speed: 12.4 * MB, connections: 8 }),
    d({ id: 2, kind: "torrent", status: "running", source: "magnet:?xt=urn:btih:0123456789abcdef", name: null, total: null, downloaded: 0, speed: 0, connections: 3 }),
    d({ id: 3, kind: "torrent", status: "running", name: "Птицы над рекой [1080p]", total: 2.1 * GB, downloaded: 0.4 * GB, speed: 3.1 * MB, connections: 27 }),
    d({ id: 4, status: "queued", name: "Сад камней 2002.mkv", source: "https://example.org/garden.mkv" }),
    d({ id: 5, status: "paused", name: "Скорый поезд 1979.avi", total: 1.4 * GB, downloaded: 0.9 * GB }),
    d({ id: 6, status: "failed", name: "Ночной сеанс.mkv", total: null, downloaded: 12 * MB, error: "Сервер ответил 404: файл не найден" }),
    d({ id: 7, status: "completed", name: "Лето в Калиновке 2009.mkv", total: 1.9 * GB, downloaded: 1.9 * GB, path: "C:\\Users\\user\\Downloads\\Лето в Калиновке 2009.mkv", finishedAt: now }),
    d({ id: 8, kind: "torrent", status: "completed", name: "Кассета № 7 (1989) — очень длинное имя раздачи с подробностями о качестве и озвучке", total: 3.3 * GB, downloaded: 3.3 * GB, finishedAt: now }),
  ];
  if (fixture === "large") {
    for (let i = 9; i <= 120; i++) list.push(d({ id: i, status: i % 3 ? "completed" : "queued", name: `Файл ${i}.mkv`, total: GB, downloaded: i % 3 ? GB : 0 }));
  }
  return list;
}

/**
 * A stand-in "frame" for the mock `poster:` protocol: an original abstract landscape (sky,
 * hills, sun) whose colours depend on the movie and the picture version. No real images.
 */
export function mockFrame(id: number, version: number, custom = false): string {
  const hue = (id * 47 + version * 83) % 360;
  const sun = 20 + ((id * 13 + version * 29) % 60);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90">` +
    `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},55%,32%)"/>` +
    `<stop offset="1" stop-color="hsl(${(hue + 40) % 360},60%,62%)"/></linearGradient></defs>` +
    `<rect width="160" height="90" fill="url(#s)"/>` +
    `<circle cx="${sun * 1.6}" cy="34" r="11" fill="hsl(${(hue + 180) % 360},80%,80%)" opacity="0.85"/>` +
    `<path d="M0 70 Q40 48 80 66 T160 60 V90 H0z" fill="hsl(${(hue + 200) % 360},35%,22%)"/>` +
    `<path d="M0 80 Q50 64 100 78 T160 74 V90 H0z" fill="hsl(${(hue + 220) % 360},30%,14%)"/>` +
    (custom ? `<rect x="4" y="4" width="152" height="82" fill="none" stroke="#fff" stroke-width="2" opacity="0.6"/>` : "") +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function fixtureFromUrl(): Fixture {
  const f = new URLSearchParams(window.location.search).get("fixture");
  return f === "empty" || f === "large" ? f : "demo";
}

export function installMockBackend(fixture: Fixture = typeof window !== "undefined" ? fixtureFromUrl() : "demo"): MockBackend {
  const { folders, movies } = makeMovies(fixture);
  const frozen = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("frozen");
  const b: MockBackend = {
    calls: [],
    movies,
    folders,
    downloads: makeDownloads(fixture),
    settings: { downloadDir: "C:\\Users\\user\\Downloads", maxActive: 3, speedLimit: 0, connections: 8, addToLibrary: true },
    pictures: { autoFrames: true, ffmpegPath: "", ffmpeg: "C:\\Tools\\ffmpeg\\bin\\ffmpeg.exe" },
    series: [],
    updates: {
      channel: "stable",
      autoCheck: true,
      currentVersion: "1.0.0",
      enabled: true,
      manifests: { stable: "1.0.0", preview: "1.1.0-preview.1" },
      checkError: null,
    },
    dialog: { ask: true, open: null },
    tick(seconds) {
      for (const d of b.downloads) {
        if (d.status !== "running" || !d.total || !d.speed) continue;
        d.downloaded = Math.min(d.total, d.downloaded + d.speed * seconds);
        if (d.downloaded >= d.total) {
          d.status = "completed";
          d.speed = 0;
          d.connections = 0;
          d.finishedAt = Math.floor(Date.now() / 1000);
        }
      }
    },
    count: (cmd) => b.calls.filter((c) => c.cmd === cmd).length,
    emitLibraryChanged: (added) => emit("library-changed", { added, updated: 0, missing: 0 }),
    hold(cmd) {
      let open: (error: string | null) => void = () => {};
      const opened = new Promise<string | null>((r) => (open = r));
      let pending = 0;
      const gate = {
        wait: async () => {
          pending++;
          const error = await opened;
          pending--;
          if (error !== null) throw error;
        },
      };
      held.set(cmd, gate);
      const done = (error: string | null) => {
        if (held.get(cmd) === gate) held.delete(cmd);
        open(error);
      };
      return {
        release: () => done(null),
        fail: (message) => done(message),
        get pending() {
          return pending;
        },
      };
    },
  };
  const held = new Map<string, { wait: () => Promise<void> }>();

  let last = Date.now();
  const find = (id: unknown) => b.downloads.find((d) => d.id === id);

  mockIPC(
    async (cmd, payload) => {
      const args = (payload ?? {}) as Record<string, unknown>;
      b.calls.push({ cmd, args });
      const gate = held.get(cmd);
      if (gate) await gate.wait();
      switch (cmd) {
        case "library_folders":
          return b.folders.map((f) => ({ ...f }));
        case "list_movies": {
          const q = String(args.search ?? "").toLowerCase();
          return b.movies
            .filter((m) => !q || [m.title, m.comment, ...m.genres].some((s) => s.toLowerCase().includes(q)))
            .map((m) => ({ ...m, genres: [...m.genres] }));
        }
        case "add_library_folder": {
          const id = Math.max(0, ...b.folders.map((f) => f.id)) + 1;
          const folder = { id, path: String(args.path), movieCount: 0 };
          b.folders.push(folder);
          return { folder, report: { added: 0, updated: 0, missing: 0 } };
        }
        case "remove_library_folder":
          b.folders = b.folders.filter((f) => f.id !== args.id);
          b.movies = b.movies.filter((m) => m.folderId !== args.id);
          return null;
        case "rescan_library":
          return { report: { added: 0, updated: 0, missing: b.movies.filter((m) => m.missing).length }, errors: [] };
        case "update_movie": {
          const m = b.movies.find((x) => x.id === args.id);
          if (!m) throw "Фильм не найден";
          Object.assign(m, args.details as MovieDetails);
          return { ...m };
        }
        case "list_series":
          return b.series.map((x) => ({ ...x, genres: [...x.genres] }));
        case "update_series": {
          const d = { key: String(args.key), ...(args.details as MovieDetails) };
          b.series = [...b.series.filter((x) => x.key !== d.key), d];
          return { ...d };
        }
        case "picture_status": {
          const pending = b.pictures.ffmpeg && b.pictures.autoFrames ? 0 : b.movies.filter((m) => !m.poster && !m.missing).length;
          return { ...b.pictures, pending };
        }
        case "set_picture_settings":
          b.pictures = { ...b.pictures, ...(args.settings as PictureSettings) };
          return { ...b.pictures, pending: 0 };
        case "new_movie_frame":
        case "set_movie_picture":
        case "reset_movie_picture": {
          const m = b.movies.find((x) => x.id === args.id);
          if (!m) throw "Фильм не найден";
          if (cmd === "new_movie_frame" && !b.pictures.ffmpeg) throw "ffmpeg не найден";
          const version = (m.poster?.version ?? 0) + 1;
          m.poster =
            cmd === "reset_movie_picture" ? null : { kind: cmd === "set_movie_picture" ? "custom" : "frame", version };
          return { ...m };
        }
        case "open_movie":
        case "reveal_movie":
        case "open_download":
        case "reveal_download":
          return null;
        case "list_downloads": {
          if (!frozen) {
            const now = Date.now();
            b.tick((now - last) / 1000);
            last = now;
          }
          return b.downloads.map((d) => ({ ...d }));
        }
        case "add_download": {
          const id = Math.max(0, ...b.downloads.map((d) => d.id)) + 1;
          const src = String(args.source);
          const d: Download = {
            id, kind: src.startsWith("magnet:") || src.endsWith(".torrent") ? "torrent" : "http", source: src,
            dir: b.settings.downloadDir, name: null, path: null, status: "queued", total: null, downloaded: 0,
            error: null, addedAt: Math.floor(Date.now() / 1000), finishedAt: null, speed: 0, connections: 0,
          };
          b.downloads.push(d);
          return { ...d };
        }
        case "pause_download": {
          const d = find(args.id);
          if (d) Object.assign(d, { status: "paused", speed: 0, connections: 0 });
          return null;
        }
        case "resume_download": {
          const d = find(args.id);
          if (d) Object.assign(d, { status: "queued", error: null });
          return null;
        }
        case "remove_download":
          b.downloads = b.downloads.filter((d) => d.id !== args.id);
          return null;
        case "download_settings":
          return { ...b.settings };
        case "set_download_settings":
          b.settings = { ...(args.settings as DownloadSettings) };
          return { ...b.settings };
        case "update_status": {
          const { manifests: _m, checkError: _e, ...status } = b.updates;
          return status;
        }
        case "set_update_settings": {
          Object.assign(b.updates, args.settings as UpdateSettings);
          const { manifests: _m, checkError: _e, ...status } = b.updates;
          return status;
        }
        case "check_for_update": {
          if (b.updates.checkError) throw b.updates.checkError;
          const u = b.updates;
          const remote = u.manifests[u.channel];
          if (!remote) throw "На этом канале ещё нет выпусков с автообновлением.";
          const kind = offerUpdate(u.channel, u.currentVersion, remote);
          return kind
            ? ({ version: remote, currentVersion: u.currentVersion, kind, channel: u.channel, notes: null, date: null } satisfies UpdateInfo)
            : null;
        }
        case "install_update":
          return null;
        case "plugin:dialog|message": {
          // ask(): the plugin compares the answer with the OK label.
          b.calls.push({ cmd: "dialog:confirm", args });
          const buttons = args.buttons as { OkCancelCustom?: [string, string] } | string | undefined;
          const [ok, cancel] = typeof buttons === "object" && buttons.OkCancelCustom ? buttons.OkCancelCustom : ["Yes", "No"];
          return b.dialog.ask ? ok : cancel;
        }
        case "plugin:dialog|open":
          return b.dialog.open;
        default:
          // Event plumbing (plugin:event|listen etc.) is handled by shouldMockEvents.
          return null;
      }
    },
    { shouldMockEvents: true },
  );
  // The `poster:` protocol: generated stand-in frames instead of image files.
  const internals = (window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }).__TAURI_INTERNALS__;
  internals.convertFileSrc = (path: string, protocol = "asset") => {
    if (protocol !== "poster") return `${protocol}://localhost/${encodeURIComponent(path)}`;
    const m = b.movies.find((x) => x.id === Number(path));
    return m?.poster ? mockFrame(m.id, m.poster.version, m.poster.kind === "custom") + "#" : "data:,";
  };
  return b;
}

/** Mirror of `ml_update::offer` (crates/ml-update): what a check offers. */
export function offerUpdate(channel: UpdateChannel, current: string, remote: string): UpdateInfo["kind"] | null {
  const c = compareVersions(remote, current);
  if (c > 0) return "upgrade";
  const pre = (v: string) => v.includes("-");
  return channel === "stable" && pre(current) && !pre(remote) && c < 0 ? "rollback" : null;
}

/** Semver order, enough for `X.Y.Z` and `X.Y.Z-preview.N`. */
export function compareVersions(a: string, b: string): number {
  const split = (v: string) => {
    const [core, pre] = v.split("-", 2);
    return { core: core.split(".").map(Number), pre: pre ? pre.split(".") : [] };
  };
  const x = split(a);
  const y = split(b);
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    if (p === q) continue;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn) return Number(p) - Number(q);
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

export { clearMocks };
