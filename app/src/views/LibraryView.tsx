import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { ask, open } from "@tauri-apps/plugin-dialog";
import {
  addLibraryFolder,
  libraryFolders,
  listMovies,
  removeLibraryFolder,
  rescanLibrary,
  type Folder,
  type Movie,
} from "../api";
import { MovieEditor } from "../components/MovieEditor";

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function LibraryView({ active }: { active: boolean }) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [movies, setMovies] = useState<Movie[]>([]);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The latest search text, for reloads that finish after the user typed more.
  const searchRef = useRef(search);
  searchRef.current = search;

  const reload = useCallback(async (query: string) => {
    try {
      const [f, m] = await Promise.all([libraryFolders(), listMovies(query)]);
      setFolders(f);
      setMovies(m);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  // Finished downloads add movies: refresh with the current search.
  useEffect(() => {
    const off = listen("library-changed", () => void reload(searchRef.current));
    return () => {
      void off.then((f) => f());
    };
  }, [reload]);

  // Search as you type, with a short pause so every key press is not a query. Also reload when
  // the section is shown again: downloads may have added movies meanwhile.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => void reload(search), 200);
    return () => clearTimeout(t);
  }, [search, reload, active]);

  async function run(task: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await task());
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
      await reload(searchRef.current);
    }
  }

  const addFolder = () =>
    run(async () => {
      const picked = await open({ directory: true, multiple: false });
      if (typeof picked !== "string") return null;
      const { report } = await addLibraryFolder(picked);
      return `Добавлено ${report.added} ${plural(report.added, "видео", "видео", "видео")}.`;
    });

  const rescan = () =>
    run(async () => {
      const { report, errors } = await rescanLibrary();
      const parts = [`новых: ${report.added}`, `изменилось: ${report.updated}`, `пропало: ${report.missing}`];
      if (errors.length) {
        setError(errors.map((e) => `${e.path}: ${e.message}`).join("\n"));
      }
      return `Обновлено (${parts.join(", ")}).`;
    });

  const removeFolder = (f: Folder) =>
    run(async () => {
      const ok = await ask(`Убрать папку «${f.path}» из библиотеки? Файлы на диске останутся.`, {
        title: "Убрать папку",
        kind: "warning",
      });
      if (!ok) return null;
      await removeLibraryFolder(f.id);
      return null;
    });

  const selected = movies.find((m) => m.id === selectedId) ?? null;
  const total = folders.reduce((n, f) => n + f.movieCount, 0);

  return (
    <div className="split">
      <section className="view">
        <header className="view-header">
          <h1>Библиотека</h1>
          <div className="actions">
            <button onClick={rescan} disabled={busy || folders.length === 0}>
              Обновить
            </button>
            <button className="primary" onClick={addFolder} disabled={busy}>
              Добавить папку
            </button>
          </div>
        </header>

        {folders.length > 0 && (
          <div className="chips">
            {folders.map((f) => (
              <span key={f.id} className="chip" title={f.path}>
                {f.path} · {f.movieCount}
                <button className="chip-remove" onClick={() => removeFolder(f)} aria-label="Убрать папку">
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {total > 0 && (
          <input
            className="search"
            type="search"
            placeholder="Поиск по названию, жанру, комментарию"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}

        {busy && <p className="muted">Сканирую…</p>}
        {notice && <p className="muted">{notice}</p>}
        {error && <p className="error">{error}</p>}

        {movies.length > 0 ? (
          <table className="table">
            <thead>
              <tr>
                <th>Название</th>
                <th>Год</th>
                <th>Жанры</th>
                <th className="num">Оценка</th>
                <th className="num">Размер</th>
              </tr>
            </thead>
            <tbody>
              {movies.map((m) => (
                <tr
                  key={m.id}
                  title={m.path}
                  className={[m.id === selectedId ? "selected" : "", m.missing ? "missing" : ""].join(" ")}
                  onClick={() => setSelectedId(m.id)}
                >
                  <td>
                    {m.title}
                    {m.missing && <span className="badge">нет файла</span>}
                  </td>
                  <td>{m.year ?? ""}</td>
                  <td>{m.genres.join(", ")}</td>
                  <td className="num">{m.rating ?? ""}</td>
                  <td className="num">{m.sizeText}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          !busy && (
            <div className="empty">
              {folders.length === 0
                ? "Добавьте папку с фильмами, чтобы увидеть их здесь."
                : search
                  ? "Ничего не нашлось."
                  : "В папках библиотеки нет видео."}
            </div>
          )
        )}
      </section>

      {selected && (
        <MovieEditor
          key={selected.id}
          movie={selected}
          onSaved={(m) => setMovies((list) => list.map((x) => (x.id === m.id ? m : x)))}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
