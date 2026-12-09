import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { scanFolder, type VideoItem } from "../api";

export function LibraryView() {
  const [folder, setFolder] = useState<string | null>(null);
  const [files, setFiles] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function chooseFolder() {
    const picked = await open({ directory: true, multiple: false });
    if (typeof picked !== "string") return;
    setFolder(picked);
    setLoading(true);
    setError(null);
    try {
      setFiles(await scanFolder(picked));
    } catch (e) {
      setFiles([]);
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="view">
      <header className="view-header">
        <h1>Библиотека</h1>
        <button className="primary" onClick={chooseFolder} disabled={loading}>
          {loading ? "Сканирую…" : "Выбрать папку"}
        </button>
      </header>
      {folder && (
        <p className="muted">
          {folder} · найдено видео: {files.length}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {files.length > 0 ? (
        <table className="table">
          <thead>
            <tr>
              <th>Файл</th>
              <th>Тип</th>
              <th className="num">Размер</th>
            </tr>
          </thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.path} title={f.path}>
                <td>{f.fileName}</td>
                <td>{f.extension}</td>
                <td className="num">{f.sizeText}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        !loading &&
        !error && (
          <div className="empty">
            {folder ? "В этой папке нет видео." : "Выберите папку с фильмами, чтобы увидеть их здесь."}
          </div>
        )
      )}
    </section>
  );
}
