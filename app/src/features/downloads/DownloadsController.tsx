// The only owner of download state, commands and polling. Any number of views (full list, dock,
// summary, status bar) subscribe to one shared feed; the poll runs once at the fastest interval
// any visible subscriber asked for, and stops while nobody watches or the window is hidden.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as api from "../../api";
import type { Download } from "../../api";
import { confirmWarning, pickTorrentFiles } from "../../platform/dialogs";
import type { EventBus } from "../events";
import { newlyCompleted, summarize, toViewModel, type DownloadSummary, type DownloadVM } from "./model";

export const FAST_POLL = 700;
export const SLOW_POLL = 2000;

export interface DownloadsController {
  items: Download[];
  vms: DownloadVM[];
  summary: DownloadSummary;
  loaded: boolean;
  link: string;
  adding: boolean;
  error: string | null;
  setLink: (v: string) => void;
  submitLink: () => Promise<void>;
  addTorrentFiles: () => Promise<void>;
  pause: (id: number) => Promise<void>;
  resume: (id: number) => Promise<void>;
  remove: (id: number) => Promise<void>;
  open: (id: number) => Promise<void>;
  reveal: (id: number) => Promise<void>;
  dismissError: () => void;
  /** Register interest in live data; returns the unsubscribe. Use `useDownloadsFeed`. */
  subscribe: (key: string, intervalMs: number) => () => void;
}

const Ctx = createContext<DownloadsController | null>(null);

function useDocumentVisible() {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

export function DownloadsProvider({ events, children }: { events: EventBus; children: ReactNode }) {
  const [items, setItems] = useState<Download[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [link, setLink] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subs, setSubs] = useState<Record<string, number>>({});
  const visible = useDocumentVisible();
  const statuses = useRef<Map<number, Download["status"]> | null>(null);
  const inFlight = useRef(false);

  const reload = useCallback(async () => {
    // Never stack requests: a slow backend skips a tick instead of queueing them.
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const list = await api.listDownloads();
      for (const d of newlyCompleted(statuses.current, list)) {
        events.emit({ type: "download-completed", id: d.id, name: d.name ?? d.source });
      }
      statuses.current = new Map(list.map((d) => [d.id, d.status]));
      setItems(list);
      setLoaded(true);
    } catch (e) {
      setError(String(e));
    } finally {
      inFlight.current = false;
    }
  }, [events]);

  const intervals = Object.values(subs);
  const interval = visible && intervals.length ? Math.min(...intervals) : null;

  useEffect(() => {
    if (interval === null) return;
    void reload();
    const t = setInterval(() => void reload(), interval);
    return () => clearInterval(t);
  }, [interval, reload]);

  const subscribe = useCallback((key: string, ms: number) => {
    setSubs((s) => (s[key] === ms ? s : { ...s, [key]: ms }));
    return () => setSubs(({ [key]: _, ...rest }) => rest);
  }, []);

  const act = useCallback(
    async (task: () => Promise<unknown>) => {
      setError(null);
      try {
        await task();
      } catch (e) {
        setError(String(e));
      }
      await reload();
    },
    [reload],
  );

  const linkRef = useRef(link);
  linkRef.current = link;
  const submitLink = useCallback(async () => {
    const lines = linkRef.current
      .split(/\s+/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length || adding) return;
    setAdding(true);
    await act(async () => {
      for (const l of lines) await api.addDownload(l);
      setLink("");
    });
    setAdding(false);
  }, [act, adding]);

  const addTorrentFiles = useCallback(
    () =>
      act(async () => {
        for (const f of await pickTorrentFiles()) await api.addDownload(f);
      }),
    [act],
  );

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const remove = useCallback(
    (id: number) =>
      act(async () => {
        const d = itemsRef.current.find((x) => x.id === id);
        if (!d) return;
        let deleteFiles = false;
        if (d.status === "completed") {
          deleteFiles = await confirmWarning(`Удалить и сам файл «${d.name ?? d.source}» с диска?`, {
            title: "Убрать из списка",
            okLabel: "Удалить файл",
            cancelLabel: "Оставить файл",
          });
        }
        await api.removeDownload(id, deleteFiles);
      }),
    [act],
  );

  const pause = useCallback((id: number) => act(() => api.pauseDownload(id)), [act]);
  const resume = useCallback((id: number) => act(() => api.resumeDownload(id)), [act]);
  const open = useCallback((id: number) => act(() => api.openDownload(id)), [act]);
  const reveal = useCallback((id: number) => act(() => api.revealDownload(id)), [act]);
  const dismissError = useCallback(() => setError(null), []);

  const vms = useMemo(() => items.map(toViewModel), [items]);
  const summary = useMemo(() => summarize(items), [items]);

  const value = useMemo<DownloadsController>(
    () => ({
      items, vms, summary, loaded, link, adding, error, setLink, submitLink, addTorrentFiles, pause, resume,
      remove, open, reveal, dismissError, subscribe,
    }),
    [items, vms, summary, loaded, link, adding, error, submitLink, addTorrentFiles, pause, resume, remove, open, reveal, dismissError, subscribe],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDownloads(): DownloadsController {
  const v = useContext(Ctx);
  if (!v) throw new Error("DownloadsProvider is missing");
  return v;
}

/** Keeps download data live while the calling view is mounted. */
export function useDownloadsFeed(intervalMs: number = FAST_POLL): DownloadsController {
  const ctl = useDownloads();
  const key = useId();
  const { subscribe } = ctl;
  useEffect(() => subscribe(key, intervalMs), [subscribe, key, intervalMs]);
  return ctl;
}
