// App updates: the release channel (Stable / Preview), checks and installing (docs/updates.md).
// Kept above layouts like the other settings, so a found update and a running download survive
// switching layout or theme; the navigation shows a mark while an update waits.
import { listen } from "@tauri-apps/api/event";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as api from "../../api";
import type { UpdateChannel, UpdateInfo, UpdateProgress, UpdateStatus } from "../../api";
import { confirmWarning } from "../../platform/dialogs";

export interface UpdateController {
  status: UpdateStatus | null;
  /** What the last check found; null: nothing to install (or not checked yet). */
  update: UpdateInfo | null;
  /** A check finished since the app started or the channel changed. */
  checked: boolean;
  checking: boolean;
  saving: boolean;
  installing: boolean;
  progress: UpdateProgress | null;
  error: string | null;
  setChannel: (c: UpdateChannel) => Promise<void>;
  setAutoCheck: (on: boolean) => Promise<void>;
  check: () => Promise<void>;
  install: () => Promise<void>;
}

const Ctx = createContext<UpdateController | null>(null);

export function UpdateProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;
  // Answers of checks made for an older channel are dropped.
  const seq = useRef(0);

  useEffect(() => {
    api.updateStatus().then(setStatus, (e) => setError(String(e)));
    // The backend checks once at startup when automatic checks are on.
    const offAvailable = listen<UpdateInfo>("update-available", (e) => {
      if (e.payload.channel !== statusRef.current?.channel && statusRef.current) return;
      setUpdate(e.payload);
      setChecked(true);
    });
    const offProgress = listen<UpdateProgress>("update-progress", (e) => setProgress(e.payload));
    return () => {
      void offAvailable.then((f) => f());
      void offProgress.then((f) => f());
    };
  }, []);

  const check = useCallback(async () => {
    const n = ++seq.current;
    setChecking(true);
    setError(null);
    try {
      const found = await api.checkForUpdate();
      if (n !== seq.current) return;
      setUpdate(found);
      setChecked(true);
    } catch (e) {
      if (n === seq.current) setError(String(e));
    } finally {
      if (n === seq.current) setChecking(false);
    }
  }, []);

  const save = useCallback(async (patch: Partial<api.UpdateSettings>) => {
    const s = statusRef.current;
    if (!s) return null;
    setSaving(true);
    setError(null);
    try {
      const next = await api.setUpdateSettings({ channel: s.channel, autoCheck: s.autoCheck, ...patch });
      setStatus(next);
      return next;
    } catch (e) {
      setError(String(e));
      return null;
    } finally {
      setSaving(false);
    }
  }, []);

  const setChannel = useCallback(
    async (channel: UpdateChannel) => {
      if (statusRef.current?.channel === channel) return;
      seq.current++;
      setUpdate(null);
      setChecked(false);
      setChecking(false);
      const next = await save({ channel });
      // The new channel decides what is offered, including the way back to stable.
      if (next?.enabled) await check();
    },
    [save, check],
  );

  const setAutoCheck = useCallback(async (autoCheck: boolean) => void (await save({ autoCheck })), [save]);

  const updateRef = useRef(update);
  updateRef.current = update;
  const install = useCallback(async () => {
    const u = updateRef.current;
    if (!u) return;
    if (u.kind === "rollback") {
      const ok = await confirmWarning(
        `Будет установлена стабильная версия ${u.version} вместо ${u.currentVersion}. ` +
          "Библиотека и настройки сохранятся; перед установкой приложение сделает копию базы. " +
          "Возможности, которые появились в предварительной версии, станут недоступны.",
        { title: "Вернуться на стабильную версию?", okLabel: "Вернуться", cancelLabel: "Отмена" },
      );
      if (!ok) return;
    }
    setInstalling(true);
    setProgress(null);
    setError(null);
    try {
      // On success the app closes and the installer starts the new version.
      await api.installUpdate();
    } catch (e) {
      setError(String(e));
      setInstalling(false);
    }
  }, []);

  const value = useMemo<UpdateController>(
    () => ({ status, update, checked, checking, saving, installing, progress, error, setChannel, setAutoCheck, check, install }),
    [status, update, checked, checking, saving, installing, progress, error, setChannel, setAutoCheck, check, install],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useUpdates(): UpdateController {
  const v = useContext(Ctx);
  if (!v) throw new Error("UpdateProvider is missing");
  return v;
}
