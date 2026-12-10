// Download settings: loaded once on first use, then the unsaved draft is kept here, so closing the
// panel or switching layout/theme never loses what the user typed.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as api from "../../api";
import type { DownloadSettings } from "../../api";
import { pickFolder } from "../../platform/dialogs";

const MB = 1024 * 1024;

export interface DownloadSettingsController {
  loaded: boolean;
  draft: DownloadSettings | null;
  /** Speed limit as typed, in MB/s; empty means unlimited. */
  limit: string;
  limitValid: boolean;
  dirty: boolean;
  saving: boolean;
  saved: boolean;
  error: string | null;
  ensureLoaded: () => void;
  update: (patch: Partial<DownloadSettings>) => void;
  setLimit: (v: string) => void;
  chooseDir: () => Promise<void>;
  save: () => Promise<void>;
  discard: () => void;
}

const Ctx = createContext<DownloadSettingsController | null>(null);

const limitText = (s: DownloadSettings) => (s.speedLimit ? String(+(s.speedLimit / MB).toFixed(2)) : "");

export function parseLimit(text: string): number | null {
  const n = text.trim() === "" ? 0 : Number(text.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function DownloadSettingsProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<DownloadSettings | null>(null);
  const [draft, setDraft] = useState<DownloadSettings | null>(null);
  const [limit, setLimitText] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requested = useRef(false);

  const ensureLoaded = useCallback(() => {
    if (requested.current) return;
    requested.current = true;
    api
      .downloadSettings()
      .then((s) => {
        setStored(s);
        setDraft(s);
        setLimitText(limitText(s));
      })
      .catch((e) => {
        requested.current = false;
        setError(String(e));
      });
  }, []);

  const update = useCallback((patch: Partial<DownloadSettings>) => {
    setSaved(false);
    setDraft((d) => (d ? { ...d, ...patch } : d));
  }, []);

  const setLimit = useCallback((v: string) => {
    setSaved(false);
    setLimitText(v);
  }, []);

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const chooseDir = useCallback(async () => {
    const picked = await pickFolder(draftRef.current?.downloadDir);
    if (picked) update({ downloadDir: picked });
  }, [update]);

  const limitNumber = parseLimit(limit);
  const save = useCallback(async () => {
    const d = draftRef.current;
    if (!d || limitNumber === null || saving) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const s = await api.setDownloadSettings({ ...d, speedLimit: Math.round(limitNumber * MB) });
      setStored(s);
      setDraft(s);
      setLimitText(limitText(s));
      setSaved(true);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }, [limitNumber, saving]);

  const discard = useCallback(() => {
    if (!stored) return;
    setDraft(stored);
    setLimitText(limitText(stored));
    setSaved(false);
    setError(null);
  }, [stored]);

  const dirty =
    !!stored &&
    !!draft &&
    (JSON.stringify({ ...draft, speedLimit: 0 }) !== JSON.stringify({ ...stored, speedLimit: 0 }) ||
      limit !== limitText(stored));

  const value = useMemo<DownloadSettingsController>(
    () => ({
      loaded: stored !== null,
      draft,
      limit,
      limitValid: limitNumber !== null,
      dirty,
      saving,
      saved,
      error,
      ensureLoaded,
      update,
      setLimit,
      chooseDir,
      save,
      discard,
    }),
    [stored, draft, limit, limitNumber, dirty, saving, saved, error, ensureLoaded, update, setLimit, chooseDir, save, discard],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDownloadSettings(): DownloadSettingsController {
  const v = useContext(Ctx);
  if (!v) throw new Error("DownloadSettingsProvider is missing");
  return v;
}

/** For views that show the settings form: loads them on first display. */
export function useDownloadSettingsForm(): DownloadSettingsController {
  const ctl = useDownloadSettings();
  const { ensureLoaded } = ctl;
  useEffect(() => ensureLoaded(), [ensureLoaded]);
  return ctl;
}
