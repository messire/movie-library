import type { Movie } from "../../api";
import type { EditorState, PictureState } from "../../features/library/LibraryController";
import type { MovieDraft } from "../../features/library/model";
import { formatDate } from "../../format";
import { MoviePoster } from "../common/MoviePoster";
import { Icon } from "../../ui/icons";
import { entryText } from "./MovieGrid";
import { Alert, Badge, Button, Field, IconButton, Input, Select, Textarea } from "../../ui/primitives";

export interface MovieInspectorProps {
  movie: Movie;
  editor: EditorState;
  onEdit: (patch: Partial<MovieDraft>) => void;
  onSave: () => void;
  onReset: () => void;
  onOpen: () => void;
  onReveal: () => void;
  onClose: () => void;
  /** Show the picture large on top (card-oriented layouts); otherwise a small one. */
  withPoster?: boolean;
  picture: PictureState;
  onNewFrame: () => void;
  onChoosePicture: () => void;
  onResetPicture: () => void;
  /** Plays one episode of a series. */
  onOpenEpisode?: (id: number) => void;
}

const episodeLabel = (m: Movie, i: number) => {
  const n = m.fileName.match(/S(\d{1,2})[\s._-]?E(\d{1,3})/i);
  return n ? `S${n[1].padStart(2, "0")}E${n[2].padStart(2, "0")}` : String(i + 1);
};

function Episodes({ series, onOpen }: { series: Movie; onOpen: (id: number) => void }) {
  const episodes = series.entry?.episodes ?? [];
  return (
    <section className="episodes" aria-label="Серии">
      <h3 className="small muted">Серии</h3>
      <ol className="episodes__list">
        {episodes.map((e, i) => (
          <li key={e.id} className="episodes__item" data-missing={e.missing || undefined}>
            <button type="button" className="episodes__play" onClick={() => onOpen(e.id)} disabled={e.missing} title={e.path}>
              <Icon name="play" />
              <span className="episodes__num mono small">{episodeLabel(e, i)}</span>
              <span className="episodes__title ellipsis">{e.title}</span>
            </button>
            <span className="small muted">{e.missing ? "нет файла" : e.sizeText}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function MovieInspector({
  movie,
  editor,
  onEdit,
  onSave,
  onReset,
  onOpen,
  onReveal,
  onClose,
  withPoster,
  picture,
  onNewFrame,
  onChoosePicture,
  onResetPicture,
  onOpenEpisode,
}: MovieInspectorProps) {
  const { draft } = editor;
  const series = movie.entry?.kind === "series";
  return (
    <aside className="inspector ui-panel" aria-label="Фильм">
      <header className="ui-panel__header">
        <h2 className="ellipsis">{movie.title}</h2>
        <IconButton icon="close" label="Закрыть" onClick={onClose} />
      </header>
      <div className="ui-panel__body stack">
        <div className="inspector__picture" data-size={withPoster ? "large" : "small"}>
          <div className="inspector__poster" aria-busy={picture.busy || undefined}>
            <MoviePoster movie={movie} />
          </div>
          {!series && <div className="inspector__picture-actions" role="group" aria-label="Картинка">
            <Button size="small" icon="refresh" onClick={onNewFrame} disabled={picture.busy || movie.missing} title="Взять другой случайный кадр из середины фильма">
              {picture.busy ? "Беру кадр…" : "Другой кадр"}
            </Button>
            <Button size="small" icon="image" onClick={onChoosePicture} disabled={picture.busy} title="Выбрать файл изображения">
              Своя картинка…
            </Button>
            {movie.poster && (
              <Button size="small" variant="ghost" icon="close" onClick={onResetPicture} disabled={picture.busy} title="Убрать картинку">
                Убрать
              </Button>
            )}
          </div>}
          {picture.error && <Alert>{picture.error}</Alert>}
        </div>
        <div className="inspector__meta">
          <div className="mono small ellipsis" title={movie.path}>
            {series ? movie.path : movie.fileName}
          </div>
          <div className="row small muted">
            {series && (
              <>
                <span>{entryText(movie)}</span>
                <span>·</span>
              </>
            )}
            <span>{movie.sizeText}</span>
            <span>·</span>
            <span>добавлен {formatDate(movie.addedAt)}</span>
            {movie.missing && (
              <Badge tone="danger" icon="missing">
                файл не найден
              </Badge>
            )}
          </div>
        </div>
        <div className="row">
          <Button icon="play" variant="primary" onClick={onOpen} disabled={movie.missing}>
            {series ? "Смотреть с первой серии" : "Открыть"}
          </Button>
          <Button icon="reveal" onClick={onReveal} disabled={movie.missing}>
            Показать в папке
          </Button>
        </div>

        {series && onOpenEpisode && <Episodes series={movie} onOpen={onOpenEpisode} />}

        <form
          className="stack inspector__form"
          onSubmit={(e) => {
            e.preventDefault();
            if (editor.canSave) onSave();
          }}
        >
          <Field label="Название">
            <Input value={draft.title} onChange={(e) => onEdit({ title: e.target.value })} required />
          </Field>
          <div className="ui-field-row">
            <Field label="Год">
              <Input
                value={draft.year}
                onChange={(e) => onEdit({ year: e.target.value })}
                inputMode="numeric"
                aria-invalid={!editor.yearValid}
              />
            </Field>
            <Field label="Оценка">
              <Select value={draft.rating} onChange={(e) => onEdit({ rating: e.target.value })}>
                <option value="">—</option>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Жанры (через запятую)">
            <Input value={draft.genres} onChange={(e) => onEdit({ genres: e.target.value })} />
          </Field>
          <Field label="Комментарий">
            <Textarea rows={5} value={draft.comment} onChange={(e) => onEdit({ comment: e.target.value })} />
          </Field>
          {!editor.yearValid && <Alert>Год должен быть числом от 1880 до 2100.</Alert>}
          {editor.error && <Alert>{editor.error}</Alert>}
          <div className="row">
            <Button variant="primary" type="submit" disabled={!editor.canSave || !editor.dirty}>
              {editor.saving ? "Сохраняю…" : "Сохранить"}
            </Button>
            {editor.dirty && (
              <Button variant="ghost" onClick={onReset} disabled={editor.saving}>
                Отменить изменения
              </Button>
            )}
            {editor.dirty && <span className="small muted">Есть несохранённые изменения</span>}
          </div>
        </form>
      </div>
    </aside>
  );
}
