import { useRef, type KeyboardEvent, type MouseEvent } from "react";
import type { Movie } from "../../api";
import type { SortKey, SortState } from "../../features/library/model";
import { formatDate } from "../../format";
import { Icon } from "../../ui/icons";
import { Badge } from "../../ui/primitives";

export type ColumnId = "title" | "year" | "genres" | "rating" | "size" | "addedAt" | "path";

export const COLUMNS: { id: ColumnId; label: string; sort: SortKey; num?: boolean }[] = [
  { id: "title", label: "Название", sort: "title" },
  { id: "year", label: "Год", sort: "year", num: true },
  { id: "genres", label: "Жанры", sort: "genres" },
  { id: "rating", label: "Оценка", sort: "rating", num: true },
  { id: "size", label: "Размер", sort: "size", num: true },
  { id: "addedAt", label: "Добавлен", sort: "addedAt", num: true },
  { id: "path", label: "Путь", sort: "path" },
];

export const DEFAULT_COLUMNS: ColumnId[] = ["title", "year", "genres", "rating", "size"];

function cell(m: Movie, c: ColumnId) {
  switch (c) {
    case "title":
      return (
        <span className="movie-title-cell">
          <span className="ellipsis">{m.title}</span>
          {m.missing && (
            <Badge tone="danger" icon="missing">
              нет файла
            </Badge>
          )}
        </span>
      );
    case "year":
      return m.year ?? "";
    case "genres":
      return m.genres.join(", ");
    case "rating":
      return m.rating ?? "";
    case "size":
      return m.sizeText;
    case "addedAt":
      return formatDate(m.addedAt);
    case "path":
      return <span className="mono small">{m.path}</span>;
  }
}

export interface MovieTableProps {
  movies: Movie[];
  columns: ColumnId[];
  selectedId: number | null;
  sort: SortState;
  onSort: (key: SortKey) => void;
  onSelect: (id: number) => void;
  onOpen: (id: number) => void;
  onContextMenu: (movie: Movie, at: { x: number; y: number }) => void;
  label?: string;
}

/**
 * Sortable movie table. Keyboard: ↑/↓ move the selection, Enter plays, the context-menu key or
 * Shift+F10 opens the actions menu. Every action is also in the inspector and the menu.
 */
export function MovieTable({ movies, columns, selectedId, sort, onSort, onSelect, onOpen, onContextMenu, label = "Фильмы" }: MovieTableProps) {
  const body = useRef<HTMLTableSectionElement>(null);
  const focusRow = (id: number) =>
    requestAnimationFrame(() => body.current?.querySelector<HTMLElement>(`[data-id="${id}"]`)?.focus());

  const onKeyDown = (e: KeyboardEvent, m: Movie, i: number) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = movies[i + (e.key === "ArrowDown" ? 1 : -1)];
      if (next) {
        onSelect(next.id);
        focusRow(next.id);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!m.missing) onOpen(m.id);
    } else if (e.key === " ") {
      e.preventDefault();
      onSelect(m.id);
    } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      onContextMenu(m, { x: r.left + 24, y: r.bottom });
    }
  };

  const cols = COLUMNS.filter((c) => columns.includes(c.id));
  const tabTarget = selectedId !== null && movies.some((m) => m.id === selectedId) ? selectedId : movies[0]?.id;

  return (
    <table className="ui-table movie-table" aria-label={label}>
      <thead>
        <tr>
          {cols.map((c) => (
            <th
              key={c.id}
              className={c.num ? "num" : undefined}
              aria-sort={sort.key === c.sort ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
            >
              <button onClick={() => onSort(c.sort)}>
                {c.label}
                {sort.key === c.sort && <Icon name={sort.dir === "asc" ? "chevronUp" : "chevronDown"} />}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody ref={body}>
        {movies.map((m, i) => (
          <tr
            key={m.id}
            data-id={m.id}
            title={m.path}
            aria-selected={m.id === selectedId}
            data-missing={m.missing || undefined}
            tabIndex={m.id === tabTarget ? 0 : -1}
            onClick={() => onSelect(m.id)}
            onDoubleClick={() => !m.missing && onOpen(m.id)}
            onContextMenu={(e: MouseEvent) => {
              e.preventDefault();
              onSelect(m.id);
              onContextMenu(m, { x: e.clientX, y: e.clientY });
            }}
            onKeyDown={(e) => onKeyDown(e, m, i)}
          >
            {cols.map((c) => (
              <td key={c.id} className={[c.num ? "num" : "", c.id === "title" ? "title-col" : ""].join(" ")}>
                {cell(m, c.id)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
