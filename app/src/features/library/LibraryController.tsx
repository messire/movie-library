// The only owner of library state and library commands. Layouts and themes read the view model
// and call intents; they never touch the Tauri API.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import * as api from "../../api";
import type { Folder, Movie, SyncReport } from "../../api";
import { confirmWarning, pickFolder, pickImage } from "../../platform/dialogs";
import { plural } from "../../format";
import type { EventBus } from "../events";
import { isBool, oneOf, useLayoutPref } from "../../appearance/layoutPrefs";
import { browseFolders, collapseSeries, type Crumb } from "./entries";
import {
  DEFAULT_SORT,
  NO_FILTERS,
  checkDraft,
  draftFromMovie,
  genresOf,
  groupMovies,
  matchesFilters,
  pickRandom,
  sameDraft,
  sortMovies,
  type GroupBy,
  type LibraryFilters,
  type MovieDraft,
  type MovieGroup,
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

/** What is going on with a movie's picture in the inspector. */
export interface PictureState {
  busy: boolean;
  error: string | null;
}

/** Adds the URL the UI loads the movie's picture from. */
const withUrl = (m: Movie): Movie => ({ ...m, posterUrl: api.posterUrl(m) });

export interface LibraryController {
  // View model
  folders: Folder[];
  /** Movies as the backend returned them for the current search. */
  movies: Movie[];
  /** After filters and sorting: what lists, grids and tables show. */
  visible: Movie[];
  /** How the list is grouped, and `visible` split into those groups (one group when none). */
  groupBy: GroupBy;
  groups: MovieGroup[];
  collapsed: ReadonlySet<string>;
  /** Browsing by folder (#26): the path to the current folder; null in other views. */
  crumbs: Crumb[] | null;
  /** Episodes shown as one series card (#27). */
  collapseSeries: boolean;
  /** Videos behind the visible entries (a folder or a series counts its videos). */
  shownCount: number;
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
  setGroupBy: (g: GroupBy) => void;
  toggleGroup: (key: string) => void;
  setCollapseSeries: (on: boolean) => void;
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
  // Pictures
  picture: (id: number) => PictureState;
  newFrame: (id: number) => Promise<void>;
  choosePicture: (id: number) => Promise<void>;
  resetPicture: (id: number) => Promise<void>;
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
  const [seriesDetails, setSeriesDetails] = useState<ReadonlyMap<string, api.SeriesDetails>>(new Map());
  const [saving, setSaving] = useState<Record<number, boolean>>({});
  const [editorErrors, setEditorErrors] = useState<Record<number, string>>({});

  // Folder of every movie with a draft, so drafts of movies hidden by a search can be dropped too.
  const draftFolders = useRef(new Map<number, number | null>());
  // Movies removed with their folder: late responses about them are ignored. An id is forgotten
  // again when a reload that started after the removal returns it (SQLite may reuse ids).
  const removedIds = useRef(new Set<number>());

  const searchRef = useRef(search);
  searchRef.current = search;
  // Responses of older reloads are dropped, so a slow query never overwrites a newer one.
  const seq = useRef(0);

  const reload = useCallback(async (query: string) => {
    const n = ++seq.current;
    try {
      const [f, m, sd] = await Promise.all([api.libraryFolders(), api.listMovies(query), api.listSeries()]);
      if (n !== seq.current) return;
      setSeriesDetails(new Map((sd ?? []).map((d) => [d.key, d])));
      for (const x of m) removedIds.current.delete(x.id);
      const list = m.map(withUrl);
      setFolders(f);
      setMovies(list);
      setLoaded(true);
      setSelectedMovie((cur) => (cur && !removedIds.current.has(cur.id) ? (list.find((x) => x.id === cur.id) ?? cur) : null));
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

  // A picture was made or changed (frames are taken in the background).
  const applyMovie = useCallback((changed: Movie) => {
    if (removedIds.current.has(changed.id)) return;
    const m = withUrl(changed);
    // Only the picture comes from here: the user's own edits arrive through saveDraft.
    setMovies((list) => list.map((x) => (x.id === m.id ? { ...x, poster: m.poster, posterUrl: m.posterUrl } : x)));
    setSelectedMovie((cur) => (cur?.id === m.id ? { ...cur, poster: m.poster, posterUrl: m.posterUrl } : cur));
  }, []);
  useEffect(() => {
    const off = listen<Movie>("movie-changed", (e) => applyMovie(e.payload));
    return () => {
      void off.then((f) => f());
    };
  }, [applyMovie]);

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

  const moviesRef = useRef(movies);
  moviesRef.current = movies;
  const selectedMovieRef = useRef(selectedMovie);
  selectedMovieRef.current = selectedMovie;

  // After a folder is removed (its movies are deleted by the backend): close the inspector of a
  // removed movie and drop the drafts and errors of removed movies. Other folders are untouched.
  const forgetFolder = useCallback((folderId: number) => {
    const gone = new Set<number>();
    for (const m of moviesRef.current) if (m.folderId === folderId) gone.add(m.id);
    for (const [id, fid] of draftFolders.current) if (fid === folderId) gone.add(id);
    // Responses of reloads started before the removal are stale now.
    seq.current++;
    const sel = selectedMovieRef.current;
    if (sel && sel.folderId === folderId) gone.add(sel.id);
    setSelectedMovie((cur) => (cur && gone.has(cur.id) ? null : cur));
    setSelectedId((cur) => (cur !== null && gone.has(cur) ? null : cur));
    for (const id of gone) {
      removedIds.current.add(id);
      draftFolders.current.delete(id);
    }
    const drop = <T,>(rec: Record<number, T>) => {
      let changed = false;
      const next: Record<number, T> = {};
      for (const [k, v] of Object.entries(rec)) {
        if (gone.has(Number(k))) changed = true;
        else next[Number(k)] = v;
      }
      return changed ? next : rec;
    };
    setDrafts(drop);
    setEditorErrors(drop);
    setMovies((list) => list.filter((m) => !gone.has(m.id)));
  }, []);

  const removeFolder = useCallback(
    (f: Folder) =>
      run(async () => {
        const ok = await confirmWarning(`Убрать папку «${f.path}» из библиотеки? Файлы на диске останутся.`, {
          title: "Убрать папку",
        });
        if (!ok) return null;
        await api.removeLibraryFolder(f.id);
        forgetFolder(f.id);
        setFilterState((cur) => (cur.folder?.folderId === f.id ? { ...cur, folder: null } : cur));
        return null;
      }),
    [run, forgetFolder],
  );

  // Grouping and series cards are remembered between runs; collapsed groups only for this run.
  const [groupBy, setGroupByPref] = useLayoutPref<GroupBy>("library.groupBy", "none", oneOf("none", "year", "genre", "folder"));
  const [collapseOn, setCollapseSeries] = useLayoutPref<boolean>("library.collapseSeries", true, isBool);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  // What the list shows. Browsing by folder without a search or filter: the current folder's
  // sub-folders, then the movies right in it. Otherwise everything that matches, flat (a folder
  // chosen while browsing still limits the list to that branch).
  const view = useMemo(() => {
    const series = (list: Movie[]) => (collapseOn ? collapseSeries(list, seriesDetails) : list);
    const browsing = groupBy === "folder";
    const plain = !search.trim() && filters.genre === null && filters.availability === "all";
    if (browsing && plain) {
      const b = browseFolders(movies, folders, filters.folder);
      return { visible: [...b.folders, ...sortMovies(series(b.movies), sort)], crumbs: b.crumbs };
    }
    const list = sortMovies(series(movies.filter((m) => matchesFilters(m, filters, folders))), sort);
    return { visible: list, crumbs: browsing ? browseFolders(movies, folders, filters.folder).crumbs : null };
  }, [movies, folders, filters, sort, search, groupBy, collapseOn, seriesDetails]);
  const visible = view.visible;
  const groups = useMemo(() => groupMovies(visible, groupBy === "folder" ? "none" : groupBy), [visible, groupBy]);
  const shownCount = useMemo(() => visible.reduce((n, m) => n + (m.entry?.count ?? 1), 0), [visible]);

  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const select = useCallback(
    (id: number | null) => {
      const entry = id !== null && id < 0 ? visibleRef.current.find((m) => m.id === id) : undefined;
      // A folder is opened, not selected.
      if (entry?.entry?.kind === "folder" && entry.entry.filter) {
        setFilterState((f) => ({ ...f, folder: entry.entry!.filter! }));
        return;
      }
      setSelectedId(id);
      setSelectedMovie(id === null ? null : (entry ?? movies.find((m) => m.id === id) ?? null));
    },
    [movies],
  );
  const setGroupBy = useCallback(
    (g: GroupBy) => {
      setGroupByPref(g);
      setCollapsed(new Set());
    },
    [setGroupByPref],
  );
  const toggleGroup = useCallback(
    (key: string) =>
      setCollapsed((cur) => {
        const next = new Set(cur);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    [],
  );

  const selectRandom = useCallback(() => {
    const candidates = visible.filter((m) => m.entry?.kind !== "folder");
    const m = pickRandom(candidates.length ? candidates : movies);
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

  // A series plays from its first episode that is on disk; a folder opens in the list.
  const fileOf = useCallback((id: number): number | null => {
    if (id > 0) return id;
    const e = visibleRef.current.find((m) => m.id === id) ?? selectedMovieRef.current;
    if (e?.id !== id) return null;
    if (e.entry?.kind === "folder" && e.entry.filter) {
      setFilterState((f) => ({ ...f, folder: e.entry!.filter! }));
      return null;
    }
    return e.entry?.episodes?.find((x) => !x.missing)?.id ?? null;
  }, []);
  const openMovie = useCallback(
    async (id: number) => {
      const file = fileOf(id);
      if (file !== null) await api.openMovie(file).catch((e) => setError(String(e)));
    },
    [fileOf],
  );
  const revealMovie = useCallback(
    async (id: number) => {
      const file = fileOf(id);
      if (file !== null) await api.revealMovie(file).catch((e) => setError(String(e)));
    },
    [fileOf],
  );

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
    if (removedIds.current.has(movie.id)) return;
    draftFolders.current.set(movie.id, movie.folderId);
    setDrafts((d) => ({ ...d, [movie.id]: { ...(d[movie.id] ?? draftFromMovie(movie)), ...patch } }));
  }, []);

  const resetDraft = useCallback((id: number) => {
    draftFolders.current.delete(id);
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
      if (!details || savingRef.current.has(movie.id) || removedIds.current.has(movie.id)) return;
      savingRef.current.add(movie.id);
      setSaving((s) => ({ ...s, [movie.id]: true }));
      setEditorErrors(({ [movie.id]: _, ...rest }) => rest);
      try {
        const key = movie.entry?.kind === "series" ? movie.entry.key : undefined;
        if (key) {
          // A series: its details are stored by key; the card is rebuilt from them.
          const d = await api.updateSeries(key, details);
          setSeriesDetails((cur) => new Map(cur).set(key, d));
          setSelectedMovie((cur) => (cur?.id === movie.id ? { ...cur, ...details } : cur));
        } else {
          const saved = withUrl(await api.updateMovie(movie.id, details));
          if (removedIds.current.has(saved.id)) return;
          setMovies((list) => list.map((x) => (x.id === saved.id ? saved : x)));
          setSelectedMovie((cur) => (cur?.id === saved.id ? saved : cur));
        }
        // Drop the draft only if nothing changed since the snapshot; later input stays unsaved.
        setDrafts((d) => {
          const cur = d[movie.id];
          if (!cur || !sameDraft(cur, draft)) return d;
          draftFolders.current.delete(movie.id);
          const { [movie.id]: _, ...rest } = d;
          return rest;
        });
      } catch (e) {
        if (!removedIds.current.has(movie.id)) setEditorErrors((m) => ({ ...m, [movie.id]: String(e) }));
      } finally {
        savingRef.current.delete(movie.id);
        setSaving(({ [movie.id]: _, ...rest }) => rest);
      }
    },
    [],
  );

  const [pictures, setPictures] = useState<Record<number, PictureState>>({});
  const picture = useCallback((id: number): PictureState => pictures[id] ?? { busy: false, error: null }, [pictures]);
  const pictureTask = useCallback(
    async (id: number, task: () => Promise<Movie | null>) => {
      setPictures((p) => ({ ...p, [id]: { busy: true, error: null } }));
      try {
        const m = await task();
        if (m) applyMovie(m);
        setPictures(({ [id]: _, ...rest }) => rest);
      } catch (e) {
        setPictures((p) => ({ ...p, [id]: { busy: false, error: String(e) } }));
      }
    },
    [applyMovie],
  );
  const newFrame = useCallback((id: number) => pictureTask(id, () => api.newMovieFrame(id)), [pictureTask]);
  const choosePicture = useCallback(
    (id: number) =>
      pictureTask(id, async () => {
        const path = await pickImage();
        return path ? api.setMoviePicture(id, path) : null;
      }),
    [pictureTask],
  );
  const resetPicture = useCallback((id: number) => pictureTask(id, () => api.resetMoviePicture(id)), [pictureTask]);

  const dismissMessages = useCallback(() => {
    setNotice(null);
    setError(null);
  }, []);

  const value = useMemo<LibraryController>(
    () => ({
      folders,
      movies,
      visible,
      groupBy,
      groups,
      collapsed,
      crumbs: view.crumbs,
      collapseSeries: collapseOn,
      shownCount,
      setCollapseSeries,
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
      selected:
        selectedId === null
          ? null
          : ((selectedId < 0 ? visible.find((m) => m.id === selectedId) : movies.find((m) => m.id === selectedId)) ?? selectedMovie),
      setSearch,
      setGroupBy,
      toggleGroup,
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
      picture,
      newFrame,
      choosePicture,
      resetPicture,
    }),
    [
      folders, movies, visible, groupBy, groups, collapsed, setGroupBy, toggleGroup, view, collapseOn, shownCount,
      setCollapseSeries, loaded, search, sort, filters, busy, notice, error, selectedId, selectedMovie,
      select, selectRandom, toggleSort, setFilters, clearFilters, addFolder, removeFolder, rescan, openMovie,
      revealMovie, dismissMessages, editor, editDraft, resetDraft, saveDraft, picture, newFrame, choosePicture,
      resetPicture,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLibrary(): LibraryController {
  const v = useContext(Ctx);
  if (!v) throw new Error("LibraryProvider is missing");
  return v;
}
