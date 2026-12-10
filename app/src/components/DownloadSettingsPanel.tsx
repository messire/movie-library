import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { downloadSettings, setDownloadSettings, type DownloadSettings } from "../api";

const MB = 1024 * 1024;

export function DownloadSettingsPanel({ onClose }: { onClose: () => void }) {
  const [settings, setSettings] = useState<DownloadSettings | null>(null);
  const [limit, setLimit] = useState("");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    downloadSettings()
      .then((s) => {
        setSettings(s);
        setLimit(s.speedLimit ? String(+(s.speedLimit / MB).toFixed(2)) : "");
      })
      .catch((e) => setError(String(e)));
  }, []);

  if (!settings) return <aside className="panel">{error && <p className="error">{error}</p>}</aside>;

  const limitNumber = limit.trim() === "" ? 0 : Number(limit.replace(",", "."));
  const limitValid = Number.isFinite(limitNumber) && limitNumber >= 0;

  async function chooseDir() {
    const picked = await open({ directory: true, multiple: false, defaultPath: settings?.downloadDir });
    if (typeof picked === "string" && settings) setSettings({ ...settings, downloadDir: picked });
  }

  async function save() {
    if (!settings) return;
    setError(null);
    setSaved(false);
    try {
      const s = await setDownloadSettings({ ...settings, speedLimit: Math.round(limitNumber * MB) });
      setSettings(s);
      setSaved(true);
    } catch (e) {
      setError(String(e));
    }
  }

  const set = (patch: Partial<DownloadSettings>) => {
    setSaved(false);
    setSettings({ ...settings, ...patch });
  };

  return (
    <aside className="panel">
      <header className="panel-header">
        <h2>Настройки загрузок</h2>
        <button className="icon" onClick={onClose} aria-label="Закрыть">
          ×
        </button>
      </header>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (limitValid) void save();
        }}
      >
        <label>
          Папка для загрузок
          <div className="row-inline">
            <input value={settings.downloadDir} readOnly title={settings.downloadDir} />
            <button type="button" onClick={chooseDir}>
              Выбрать
            </button>
          </div>
        </label>
        <div className="row">
          <label>
            Одновременно
            <input
              type="number"
              min={1}
              max={20}
              value={settings.maxActive}
              onChange={(e) => set({ maxActive: Number(e.target.value) })}
            />
          </label>
          <label>
            Соединений на файл
            <input
              type="number"
              min={1}
              max={32}
              value={settings.connections}
              onChange={(e) => set({ connections: Number(e.target.value) })}
            />
          </label>
        </div>
        <label>
          Ограничение скорости, МБ/с (пусто = без ограничения)
          <input
            value={limit}
            onChange={(e) => {
              setSaved(false);
              setLimit(e.target.value);
            }}
            inputMode="decimal"
            aria-invalid={!limitValid}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.addToLibrary}
            onChange={(e) => set({ addToLibrary: e.target.checked })}
          />
          Добавлять скачанные видео в библиотеку
        </label>
        {error && <p className="error">{error}</p>}
        {saved && <p className="muted">Сохранено.</p>}
        <button className="primary" type="submit" disabled={!limitValid}>
          Сохранить
        </button>
      </form>
    </aside>
  );
}
