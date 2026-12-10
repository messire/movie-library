import { useState } from "react";
import { openMovie, revealMovie, updateMovie, type Movie } from "../api";

interface Props {
  movie: Movie;
  onSaved: (movie: Movie) => void;
  onClose: () => void;
}

export function MovieEditor({ movie, onSaved, onClose }: Props) {
  const [title, setTitle] = useState(movie.title);
  const [year, setYear] = useState(movie.year?.toString() ?? "");
  const [rating, setRating] = useState(movie.rating?.toString() ?? "");
  const [genres, setGenres] = useState(movie.genres.join(", "));
  const [comment, setComment] = useState(movie.comment);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const yearNumber = year.trim() === "" ? null : Number(year);
  const yearValid = yearNumber === null || (Number.isInteger(yearNumber) && yearNumber >= 1880 && yearNumber <= 2100);
  const canSave = title.trim() !== "" && yearValid && !saving;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const saved = await updateMovie(movie.id, {
        title: title.trim(),
        year: yearNumber,
        rating: rating === "" ? null : Number(rating),
        genres: genres.split(",").map((g) => g.trim()).filter(Boolean),
        comment,
      });
      onSaved(saved);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  const act = (f: (id: number) => Promise<void>) => () => f(movie.id).catch((e) => setError(String(e)));

  return (
    <aside className="panel">
      <header className="panel-header">
        <h2>Фильм</h2>
        <button className="icon" onClick={onClose} aria-label="Закрыть">
          ×
        </button>
      </header>

      <p className="muted path" title={movie.path}>
        {movie.fileName} · {movie.sizeText}
      </p>
      <div className="actions">
        <button onClick={act(openMovie)} disabled={movie.missing}>
          Открыть
        </button>
        <button onClick={act(revealMovie)} disabled={movie.missing}>
          Показать в папке
        </button>
      </div>

      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) void save();
        }}
      >
        <label>
          Название
          <input value={title} onChange={(e) => setTitle(e.target.value)} required />
        </label>
        <div className="row">
          <label>
            Год
            <input
              value={year}
              onChange={(e) => setYear(e.target.value)}
              inputMode="numeric"
              aria-invalid={!yearValid}
            />
          </label>
          <label>
            Оценка
            <select value={rating} onChange={(e) => setRating(e.target.value)}>
              <option value="">—</option>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Жанры (через запятую)
          <input value={genres} onChange={(e) => setGenres(e.target.value)} />
        </label>
        <label>
          Комментарий
          <textarea rows={5} value={comment} onChange={(e) => setComment(e.target.value)} />
        </label>
        {!yearValid && <p className="error">Год должен быть числом от 1880 до 2100.</p>}
        {error && <p className="error">{error}</p>}
        <button className="primary" type="submit" disabled={!canSave}>
          {saving ? "Сохраняю…" : "Сохранить"}
        </button>
      </form>
    </aside>
  );
}
