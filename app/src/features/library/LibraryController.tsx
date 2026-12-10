// The only owner of library state and library commands. Layouts and themes read the view model
// and call intents; they never touch the Tauri API.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../../api";
import type { Folder, Movie, SyncReport } from "../../api";
import { confirmWarning, pickFolder } from "../../platform/dialogs";
import { plural } from "../../format";
import type { EventBus } from "../events";
import {
  DEFAULT_SORT,
  NO_FILTERS,
  checkDraft,
  draftFromMovie,
  genresOf,
  matchesFilters,
  pickRandom,
  sameDraft,
  sortMovies,
  type LibraryFilters,
  type MovieDraft,
  type SortKey,
  type SortState,
} from "./model";

export interface EditorState {
  draft: MovieDraft;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  yearValid: boolean;
  canSave: boolean;
}

export interface LibraryController {
  // View model
  folders: Folder[];
  /** Movies as the backend returned them for the current search. */
  movies: Movie[];
  /** After filters and sorting: what lists, grids and tables show. */
  visible: Movie[];
  genres: { name: string; count: number }[];
  totalCount: number;
  loaded: boolean;
  search: string;
  sort: SortState;
  filters: LibraryFilters;
  busy: boolean;
  notice: string | null;
  error: string | null;
  selectedId: number | null;
  selected: Movie | null;
  // Intents
  setSearch: (q: string) => void;
  select: (id: number | null) => void;
  selectRandom: () => void;
  setSort: (s: SortState) => void;
  toggleSort: (key: SortKey) => void;
  setFilters: (patch: Partial<LibraryFilters>) => void;
  clearFilters: () => void;
  addFolder: () => Promise<void>;
  removeFolder: (f: Folder) => Promise<void>;
  rescan: () => Promise<void>;
  openMovie: (id: number) => Promise<void>;
  revealMovie: (id: number) => Promise<void>;
  dismissMessages: () => void;
  // Editor (drafts survive layout/theme switches and closing the inspector)
  editor: (movie: Movie) => EditorState;
  editDraft: (movie: Movie, patch: Partial<MovieDraft>) => void;
  resetDraft: (id: number) => void;
  saveDraft: (movie: Movie) => Promise<void>;
}

const Ctx = createContext<LibraryController | null>(null);

export function LibraryProvider({ active, events, children }: { active: boolean; events: EventBus; children: ReactNode }) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [movies, setMovies] = useState<Movie[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [filters, setFilterState] = useState<LibraryFilters>(NO_FILTERS);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // The selected movie is kept even when a search hides it from the list.
  const [selectedMovie, setSelectedMovie] = useState<Movie | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<number, MovieDraft>>({});
  const [saving, setSaving] = useState<Record<number, boolean>>({});
  const [editorErrors, setEditorErrors] = useState<Record<number, string>>({});

  const searchRef = useRef(search);
  searchRef.current = search;
  // Responses of older reloads are dropped, so a slow query never overwrites a newer one.
  const seq = useRef(0);

  const reload = useCallback(async (query: string) => {
    const n = ++seq.current;
    try {
      const [f, m] = await Promise.all([api.libraryFolders(), api.listMovies(query)]);
      if (n !== seq.current) return;
      setFolders(f);
      setMovies(m);
      setLoaded(true);
      setSelectedMovie((cur) => (cur ? (m.find((x) => x.id === cur.id) ?? cur) : cur));
    } catch (e) {
      if (n === seq.current) setError(String(e));
    }
  }, []);

  // Finished downloads add movies: refresh with the current search.
  useEffect(() => {
    const off = listen<SyncReport>("library-changed", (e) => {
      void reload(searchRef.current);
      if (e.payload && e.payload.added > 0) events.emit({ type: "library-imported", added: e.payload.added });
    });
    return () => {
      void off.then((f) => f());
    };
  }, [reload, events]);

  // Search as you type with a short pause; also reload when the library is shown again.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => void reload(search), 200);
    return () => clearTimeout(t);
  }, [search, reload, active]);

  const run = useCallback(
    async (task: () => Promise<string | null>) => {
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
    },
    [reload],
  );

  const addFolder = useCallback(
    () =>
      run(async () => {
        const picked = await pickFolder();
        if (!picked) return null;
        const { report } = await api.addLibraryFolder(picked);
        return `Добавлено ${report.added} ${plural(report.added, "видео", "видео", "видео")}.`;
      }),
    [run],
  );

  const rescan = useCallback(
    () =>
      run(async () => {
        const { report, errors } = await api.rescanLibrary();
        if (errors.length) setError(errors.map((e) => `${e.path}: ${e.message}`).join("\n"));
        return `Обновлено (новых: ${report.added}, изменилось: ${report.updated}, пропало: ${report.missing}).`;
      }),
    [run],
  );

  const removeFolder = useCallback(
    (f: Folder) =>
      run(async () => {
        const ok = await confirmWarning(`Убрать папку «${f.path}» из библиотеки? Файлы на диске останутся.`, {
          title: "Убрать папку",
        });
        if (!ok) return null;
        await api.removeLibraryFolder(f.id);
        setFilterState((cur) => (cur.folder?.folderId === f.id ? { ...cur, folder: null } : cur));
        return null;
      }),
    [run],
  );

  const select = useCallback(
    (id: number | null) => {
      setSelectedId(id);
      setSelectedMovie(id === null ? null : (movies.find((m) => m.id === id) ?? null));
    },
    [movies],
  );

  const visible = useMemo(
    () => sortMovies(movies.filter((m) => matchesFilters(m, filters, folders)), sort),
    [movies, filters, folders, sort],
  );

  const selectRandom = useCallback(() => {
    const m = pickRandom(visible.length ? visible : movies);
    if (m) {
      setSelectedId(m.id);
      setSelectedMovie(m);
    }
  }, [visible, movies]);

  const toggleSort = useCallback(
    (key: SortKey) =>
      setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "title" || key === "path" || key === "genres" ? "asc" : "desc" })),
    [],
  );

  const setFilters = useCallback((patch: Partial<LibraryFilters>) => setFilterState((f) => ({ ...f, ...patch })), []);
  const clearFilters = useCallback(() => setFilterState(NO_FILTERS), []);

  const openMovie = useCallback((id: number) => api.openMovie(id).catch((e) => setError(String(e))), []);
  const revealMovie = useCallback((id: number) => api.revealMovie(id).catch((e) => setError(String(e))), []);

  const editor = useCallback(
    (movie: Movie): EditorState => {
      const base = draftFromMovie(movie);
      const draft = drafts[movie.id] ?? base;
      const check = checkDraft(draft);
      const isSaving = !!saving[movie.id];
      return {
        draft,
        dirty: !sameDraft(draft, base),
        saving: isSaving,
        error: editorErrors[movie.id] ?? null,
        yearValid: check.yearValid,
        canSave: check.details !== null && !isSaving,
      };
    },
    [drafts, saving, editorErrors],
  );

  const editDraft = useCallback((movie: Movie, patch: Partial<MovieDraft>) => {
    setDrafts((d) => ({ ...d, [movie.id]: { ...(d[movie.id] ?? draftFromMovie(movie)), ...patch } }));
  }, []);

  const resetDraft = useCallback((id: number) => {
    setDrafts(({ [id]: _, ...rest }) => rest);
    setEditorErrors(({ [id]: _, ...rest }) => rest);
  }, []);

  const savingRef = useRef(new Set<number>());
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const saveDraft = useCallback(
    async (movie: Movie) => {
      // The snapshot that is sent. Edits made while the request is in flight stay in the draft.
      const draft = draftsRef.current[movie.id] ?? draftFromMovie(movie);
      const { details } = checkDraft(draft);
      // One write per click: a second submit while saving is ignored.
      if (!details || savingRef.current.has(movie.id)) return;
      savingRef.current.add(movie.id);
      setSaving((s) => ({ ...s, [movie.id]: true }));
      setEditorErrors(({ [movie.id]: _, ...rest }) => rest);
      try {
        const saved = await api.updateMovie(movie.id, details);
        setMovies((list) => list.map((x) => (x.id === saved.id ? saved : x)));
        setSelectedMovie((cur) => (cur?.id === saved.id ? saved : cur));
        // Drop the draft only if nothing changed since the snapshot; later input stays unsaved.
        setDrafts((d) => {
          const cur = d[movie.id];
          if (!cur || !sameDraft(cur, draft)) return d;
          const { [movie.id]: _, ...rest } = d;
          return rest;
        });
      } catch (e) {
        setEditorErrors((m) => ({ ...m, [movie.id]: String(e) }));
      } finally {
        savingRef.current.delete(movie.id);
        setSaving(({ [movie.id]: _, ...rest }) => rest);
      }
    },
    [],
  );

  const dismissMessages = useCallback(() => {
    setNotice(null);
    setError(null);
  }, []);

  const value = useMemo<LibraryController>(
    () => ({
      folders,
      movies,
      visible,
      genres: genresOf(movies),
      totalCount: folders.reduce((n, f) => n + f.movieCount, 0),
      loaded,
      search,
      sort,
      filters,
      busy,
      notice,
      error,
      selectedId,
      selected: selectedId === null ? null : (movies.find((m) => m.id === selectedId) ?? selectedMovie),
      setSearch,
      select,
      selectRandom,
      setSort,
      toggleSort,
      setFilters,
      clearFilters,
      addFolder,
      removeFolder,
      rescan,
      openMovie,
      revealMovie,
      dismissMessages,
      editor,
      editDraft,
      resetDraft,
      saveDraft,
    }),
    [
      folders, movies, visible, loaded, search, sort, filters, busy, notice, error, selectedId, selectedMovie,
      select, selectRandom, toggleSort, setFilters, clearFilters, addFolder, removeFolder, rescan, openMovie,
      revealMovie, dismissMessages, editor, editDraft, resetDraft, saveDraft,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLibrary(): LibraryController {
  const v = useContext(Ctx);
  if (!v) throw new Error("LibraryProvider is missing");
  return v;
}
