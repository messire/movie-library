import { useCallback, useEffect, useState } from "react";
import { ask, open } from "@tauri-apps/plugin-dialog";
import {
  addDownload,
  listDownloads,
  openDownload,
  pauseDownload,
  removeDownload,
  resumeDownload,
  revealDownload,
  type Download,
  type DownloadStatus,
} from "../api";
import { formatBytes, formatDuration } from "../format";
import { DownloadSettingsPanel } from "../components/DownloadSettingsPanel";

const STATUS: Record<DownloadStatus, string> = {
  queued: "В очереди",
  running: "Загружается",
  paused: "Пауза",
  completed: "Готово",
  failed: "Ошибка",
};

function title(d: Download) {
  return d.name ?? d.source;
}

export function DownloadsView({ active }: { active: boolean }) {
  const [items, setItems] = useState<Download[]>([]);
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const reload = useCallback(async () => {
    try {
      setItems(await listDownloads());
    } catch (e) {
      setError(String(e));
    }
  }, []);

  // Refresh progress while the section is visible.
  useEffect(() => {
    if (!active) return;
    void reload();
    const t = setInterval(() => void reload(), 700);
    return () => clearInterval(t);
  }, [active, reload]);

  async function act(task: () => Promise<unknown>) {
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(String(e));
    }
    await reload();
  }

  const add = () =>
    act(async () => {
      const lines = link
        .split(/\s+/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (const l of lines) await addDownload(l);
      setLink("");
    });

  const addTorrentFile = () =>
    act(async () => {
      const picked = await open({
        multiple: true,
        filters: [{ name: "Торрент", extensions: ["torrent"] }],
      });
      const files = typeof picked === "string" ? [picked] : (picked ?? []);
      for (const f of files) await addDownload(f);
    });

  const remove = (d: Download) =>
    act(async () => {
      let deleteFiles = false;
      if (d.status === "completed") {
        deleteFiles = await ask(`Удалить и сам файл «${title(d)}» с диска?`, {
          title: "Убрать из списка",
          kind: "warning",
          okLabel: "Удалить файл",
          cancelLabel: "Оставить файл",
        });
      }
      await removeDownload(d.id, deleteFiles);
    });

  return (
    <div className="split">
      <section className="view">
        <header className="view-header">
          <h1>Загрузки</h1>
          <div className="actions">
            <button onClick={() => setShowSettings((v) => !v)}>Настройки</button>
          </div>
        </header>

        <form
          className="add-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (link.trim()) void add();
          }}
        >
          <input
            className="search"
            placeholder="Ссылка на файл или magnet (можно несколько через пробел)"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
          <button className="primary" type="submit" disabled={!link.trim()}>
            Скачать
          </button>
          <button type="button" onClick={addTorrentFile}>
            Открыть .torrent
          </button>
        </form>

        {error && <p className="error">{error}</p>}

        {items.length === 0 ? (
          <div className="empty">Вставьте ссылку, чтобы начать загрузку.</div>
        ) : (
          <ul className="downloads">
            {items.map((d) => (
              <DownloadRow
                key={d.id}
                d={d}
                onPause={() => act(() => pauseDownload(d.id))}
                onResume={() => act(() => resumeDownload(d.id))}
                onRemove={() => remove(d)}
                onOpen={() => act(() => openDownload(d.id))}
                onReveal={() => act(() => revealDownload(d.id))}
              />
            ))}
          </ul>
        )}
      </section>
      {showSettings && <DownloadSettingsPanel onClose={() => setShowSettings(false)} />}
    </div>
  );
}

interface RowProps {
  d: Download;
  onPause: () => void;
  onResume: () => void;
  onRemove: () => void;
  onOpen: () => void;
  onReveal: () => void;
}

function DownloadRow({ d, onPause, onResume, onRemove, onOpen, onReveal }: RowProps) {
  const percent = d.total ? Math.min(100, (d.downloaded / d.total) * 100) : null;
  const eta = d.status === "running" && d.total && d.speed > 0 ? (d.total - d.downloaded) / d.speed : null;

  const parts: string[] = [d.kind === "torrent" && d.status === "completed" ? "Готово, раздаётся" : STATUS[d.status]];
  if (d.total) parts.push(`${formatBytes(d.downloaded)} из ${formatBytes(d.total)}`);
  else if (d.downloaded > 0) parts.push(formatBytes(d.downloaded));
  if (d.status === "running" && d.kind === "torrent" && !d.total) parts.push("ищу пиров и метаданные");
  if (d.status === "running") {
    parts.push(`${formatBytes(d.speed)}/с`);
    if (eta !== null) parts.push(`осталось ${formatDuration(eta)}`);
    if (d.kind === "torrent") parts.push(`пиров: ${d.connections}`);
    else if (d.connections > 1) parts.push(`соединений: ${d.connections}`);
  }

  return (
    <li className={`download ${d.status}`}>
      <div className="download-main">
        <div className="download-title" title={d.path ?? d.source}>
          {title(d)}
        </div>
        <div className="progress" aria-label="Прогресс">
          <div
            className={percent === null && d.status === "running" ? "progress-bar indeterminate" : "progress-bar"}
            style={{ width: `${percent ?? (d.status === "completed" ? 100 : 0)}%` }}
          />
        </div>
        <div className="muted small">
          {parts.join(" · ")}
          {d.error && <span className="error"> · {d.error}</span>}
        </div>
      </div>
      <div className="actions">
        {(d.status === "running" || d.status === "queued") && <button onClick={onPause}>Пауза</button>}
        {(d.status === "paused" || d.status === "failed") && (
          <button onClick={onResume}>{d.status === "failed" ? "Повторить" : "Продолжить"}</button>
        )}
        {d.status === "completed" && (
          <>
            <button onClick={onOpen}>Открыть</button>
            <button onClick={onReveal}>В папке</button>
          </>
        )}
        <button onClick={onRemove} aria-label="Убрать из списка">
          Убрать
        </button>
      </div>
    </li>
  );
}
