// Picture settings (automatic frames, where ffmpeg is). Kept above layouts like the other
// settings, so a typed ffmpeg path survives switching layout or theme.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as api from "../../api";
import type { PictureStatus } from "../../api";
import { pickProgram } from "../../platform/dialogs";

export interface PictureSettingsController {
  status: PictureStatus | null;
  /** ffmpeg path as typed. */
  path: string;
  pathDirty: boolean;
  saving: boolean;
  error: string | null;
  ensureLoaded: () => void;
  refresh: () => void;
  setAutoFrames: (on: boolean) => Promise<void>;
  setPath: (p: string) => void;
  choosePath: () => Promise<void>;
  savePath: () => Promise<void>;
}

const Ctx = createContext<PictureSettingsController | null>(null);

export function PictureSettingsProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<PictureStatus | null>(null);
  const [path, setPathText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requested = useRef(false);

  const refresh = useCallback(() => {
    api
      .pictureStatus()
      .then((s) => {
        setStatus(s);
        setPathText((cur) => cur ?? s.ffmpegPath);
      })
      .catch((e) => {
        requested.current = false;
        setError(String(e));
      });
  }, []);

  const ensureLoaded = useCallback(() => {
    if (requested.current) return;
    requested.current = true;
    refresh();
  }, [refresh]);

  const statusRef = useRef(status);
  statusRef.current = status;
  const save = useCallback(async (patch: Partial<api.PictureSettings>) => {
    const s = statusRef.current;
    if (!s) return;
    setSaving(true);
    setError(null);
    try {
      setStatus(await api.setPictureSettings({ autoFrames: s.autoFrames, ffmpegPath: s.ffmpegPath, ...patch }));
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }, []);

  const setAutoFrames = useCallback((on: boolean) => save({ autoFrames: on }), [save]);
  const setPath = useCallback((p: string) => setPathText(p), []);
  const pathRef = useRef(path);
  pathRef.current = path;
  const savePath = useCallback(() => save({ ffmpegPath: (pathRef.current ?? "").trim() }), [save]);
  const choosePath = useCallback(async () => {
    const picked = await pickProgram();
    if (picked) setPathText(picked);
  }, []);

  const typed = path ?? status?.ffmpegPath ?? "";
  const value = useMemo<PictureSettingsController>(
    () => ({
      status,
      path: typed,
      pathDirty: !!status && typed.trim() !== status.ffmpegPath,
      saving,
      error,
      ensureLoaded,
      refresh,
      setAutoFrames,
      setPath,
      choosePath,
      savePath,
    }),
    [status, typed, saving, error, ensureLoaded, refresh, setAutoFrames, setPath, choosePath, savePath],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePictureSettings(): PictureSettingsController {
  const v = useContext(Ctx);
  if (!v) throw new Error("PictureSettingsProvider is missing");
  return v;
}

/** The controller, loaded when the form is shown; the waiting count is refreshed while open. */
export function usePictureSettingsForm(): PictureSettingsController {
  const c = usePictureSettings();
  const { ensureLoaded, refresh } = c;
  useEffect(() => {
    ensureLoaded();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [ensureLoaded, refresh]);
  return c;
}
