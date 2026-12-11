import { useRef, type KeyboardEvent } from "react";
import type { Movie } from "../../api";
import type { MovieGroup } from "../../features/library/model";
import { MoviePoster } from "../common/MoviePoster";
import { Icon } from "../../ui/icons";
import { plural } from "../../format";
import { Badge } from "../../ui/primitives";

export interface MovieCardProps {
  movie: Movie;
  selected: boolean;
  tabIndex: number;
  onSelect: () => void;
  onOpen: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void;
  onContextMenu: (at: { x: number; y: number }) => void;
}

/** What a folder or series entry holds, in words. */
export function entryText(m: Movie): string {
  const e = m.entry;
  if (!e) return "";
  if (e.kind === "folder") return `${e.count} ${plural(e.count, "видео", "видео", "видео")}`;
  const seasons = e.seasons ?? 1;
  return `${e.count} ${plural(e.count, "серия", "серии", "серий")}` + (seasons > 1 ? ` · ${seasons} ${plural(seasons, "сезон", "сезона", "сезонов")}` : "");
}

/** Marks a folder or a series on its card, over the picture. */
function EntryBadge({ movie }: { movie: Movie }) {
  return (
    <span className="entry-badge" data-kind={movie.entry!.kind}>
      <Icon name={movie.entry!.kind === "folder" ? "folder" : "list"} />
      {movie.entry!.kind === "folder" ? "Папка" : entryText(movie)}
    </span>
  );
}

/** Card: the movie's picture (or the theme's placeholder), title, year, genres, rating, availability. */
export function MovieCard({ movie: m, selected, tabIndex, onSelect, onOpen, onKeyDown, onContextMenu }: MovieCardProps) {
  return (
    <li
      role="option"
      aria-selected={selected}
      data-id={m.id}
      data-missing={m.missing || undefined}
      data-entry={m.entry?.kind}
      tabIndex={tabIndex}
      className="movie-card"
      title={m.entry?.kind === "folder" ? `Открыть папку ${m.path}` : m.path}
      aria-label={m.entry ? `${m.entry.kind === "folder" ? "Папка" : "Сериал"} ${m.title}, ${entryText(m)}` : undefined}
      onClick={onSelect}
      onDoubleClick={() => !m.missing && onOpen()}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        onSelect();
        onContextMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <MoviePoster movie={m} />
      {m.entry && <EntryBadge movie={m} />}
      <div className="movie-card__body">
        <div className="movie-card__title" title={m.title}>
          {m.title}
        </div>
        <div className="movie-card__meta small muted">
          <span>{m.entry?.kind === "folder" ? entryText(m) : (m.year ?? "год ?")}</span>
          {m.rating !== null && (
            <span className="movie-card__rating" aria-label={`оценка ${m.rating} из 10`}>
              <Icon name="star" />
              {m.rating}
            </span>
          )}
        </div>
        {m.genres.length > 0 && <div className="movie-card__genres small muted ellipsis">{m.genres.join(", ")}</div>}
        {m.missing && (
          <Badge tone="danger" icon="missing">
            нет файла
          </Badge>
        )}
      </div>
    </li>
  );
}

export interface MovieGridProps {
  movies: Movie[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onOpen: (id: number) => void;
  onContextMenu: (movie: Movie, at: { x: number; y: number }) => void;
  /** Minimum card width in px (the size control). */
  cardWidth: number;
  label?: string;
  /** Single row that scrolls sideways (dashboard collections). */
  row?: boolean;
}

/**
 * Card grid. Keyboard: arrows move the selection (by row and column), Enter plays, the
 * context-menu key or Shift+F10 opens the actions menu.
 */
export function MovieGrid({ movies, selectedId, onSelect, onOpen, onContextMenu, cardWidth, label = "Фильмы", row }: MovieGridProps) {
  const list = useRef<HTMLUListElement>(null);
  const tabTarget = selectedId !== null && movies.some((m) => m.id === selectedId) ? selectedId : movies[0]?.id;

  const columns = () => {
    const el = list.current;
    if (!el || row) return 1;
    const items = Array.from(el.children) as HTMLElement[];
    const top = items[0]?.offsetTop;
    const n = items.findIndex((c) => c.offsetTop !== top);
    return n > 0 ? n : Math.max(1, items.length);
  };

  const move = (i: number) => {
    const m = movies[Math.max(0, Math.min(movies.length - 1, i))];
    if (!m) return;
    onSelect(m.id);
    requestAnimationFrame(() => {
      const el = list.current?.querySelector<HTMLElement>(`[data-id="${m.id}"]`);
      el?.focus();
      el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    });
  };

  const onKey = (e: KeyboardEvent<HTMLElement>, m: Movie, i: number) => {
    const cols = columns();
    const step: Record<string, number> = row
      ? { ArrowRight: 1, ArrowLeft: -1 }
      : { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols };
    if (e.key in step) {
      e.preventDefault();
      move(i + step[e.key]);
    } else if (e.key === "Home") {
      e.preventDefault();
      move(0);
    } else if (e.key === "End") {
      e.preventDefault();
      move(movies.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!m.missing) onOpen(m.id);
    } else if (e.key === " ") {
      e.preventDefault();
      onSelect(m.id);
    } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      onContextMenu(m, { x: r.left + 16, y: r.top + 40 });
    }
  };

  return (
    <ul
      ref={list}
      role="listbox"
      aria-label={label}
      aria-orientation={row ? "horizontal" : undefined}
      className={row ? "movie-grid movie-grid--row" : "movie-grid"}
      style={{ ["--card-width" as string]: `${cardWidth}px` }}
    >
      {movies.map((m, i) => (
        <MovieCard
          key={m.id}
          movie={m}
          selected={m.id === selectedId}
          tabIndex={m.id === tabTarget ? 0 : -1}
          onSelect={() => onSelect(m.id)}
          onOpen={() => onOpen(m.id)}
          onKeyDown={(e) => onKey(e, m, i)}
          onContextMenu={(at) => onContextMenu(m, at)}
        />
      ))}
    </ul>
  );
}

/** Header of a group (#25): a toggle with the name and the count. */
export function GroupHeader({ group, open, onToggle }: { group: MovieGroup; open: boolean; onToggle: () => void }) {
  return (
    <h2 className="group-header">
      <button type="button" className="group-toggle" aria-expanded={open} onClick={onToggle}>
        <Icon name={open ? "chevronDown" : "chevronRight"} />
        <span className="group-toggle__label">{group.label}</span>
        <span className="group-toggle__count">{group.movies.length}</span>
      </button>
    </h2>
  );
}

/** Cards in groups, each group with its own header and grid. */
export function GroupedMovieGrid({
  groups,
  collapsed,
  onToggleGroup,
  ...grid
}: Omit<MovieGridProps, "movies" | "label" | "row"> & {
  groups: MovieGroup[];
  collapsed: ReadonlySet<string>;
  onToggleGroup: (key: string) => void;
}) {
  return (
    <div className="movie-groups">
      {groups.map((g) => {
        const open = !collapsed.has(g.key);
        return (
          <section key={g.key} className="movie-group" aria-label={g.label}>
            <GroupHeader group={g} open={open} onToggle={() => onToggleGroup(g.key)} />
            {open && <MovieGrid {...grid} movies={g.movies} label={g.label} />}
          </section>
        );
      })}
    </div>
  );
}
