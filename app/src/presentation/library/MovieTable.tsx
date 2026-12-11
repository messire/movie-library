import { useRef, type KeyboardEvent, type MouseEvent } from "react";
import type { Movie } from "../../api";
import type { MovieGroup, SortKey, SortState } from "../../features/library/model";
import { formatDate } from "../../format";
import { Icon } from "../../ui/icons";
import { Badge } from "../../ui/primitives";
import { entryText } from "./MovieGrid";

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
          {m.entry && <Icon name={m.entry.kind === "folder" ? "folder" : "list"} label={m.entry.kind === "folder" ? "Папка" : "Сериал"} />}
          <span className="ellipsis">{m.title}</span>
          {m.entry && <span className="small muted entry-count">{entryText(m)}</span>}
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
  /** Grouped rows (#25): a header row per group; `movies` is ignored then. */
  groups?: MovieGroup[];
  collapsed?: ReadonlySet<string>;
  onToggleGroup?: (key: string) => void;
}

/**
 * Sortable movie table. Keyboard: ↑/↓ move the selection, Enter plays, the context-menu key or
 * Shift+F10 opens the actions menu. Every action is also in the inspector and the menu.
 */
export function MovieTable({
  movies,
  columns,
  selectedId,
  sort,
  onSort,
  onSelect,
  onOpen,
  onContextMenu,
  label = "Фильмы",
  groups,
  collapsed,
  onToggleGroup,
}: MovieTableProps) {
  const table = useRef<HTMLTableElement>(null);
  const sections = groups ?? [{ key: "all", label: "", movies }];
  const open = (g: MovieGroup) => !collapsed?.has(g.key);
  // Rows in screen order; with genre groups a movie can appear more than once.
  const rows = sections.flatMap((g) => (open(g) ? g.movies.map((m) => ({ g, m })) : []));
  const focusRow = (i: number) =>
    requestAnimationFrame(() => table.current?.querySelector<HTMLElement>(`tbody tr[data-row="${i}"]`)?.focus());

  const onKeyDown = (e: KeyboardEvent, m: Movie, i: number) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const j = i + (e.key === "ArrowDown" ? 1 : -1);
      const next = rows[j];
      if (next) {
        onSelect(next.m.id);
        focusRow(j);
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
  const tabIndexRow = Math.max(0, rows.findIndex((r) => r.m.id === selectedId));
  let index = 0;

  return (
    <table className="ui-table movie-table" aria-label={label} ref={table}>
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
      {sections.map((g) => (
        <tbody key={g.key} data-group={groups ? g.key : undefined}>
          {groups && (
            <tr className="group-row">
              <th colSpan={cols.length} scope="rowgroup">
                <button type="button" className="group-toggle" aria-expanded={open(g)} onClick={() => onToggleGroup?.(g.key)}>
                  <Icon name={open(g) ? "chevronDown" : "chevronRight"} />
                  <span className="group-toggle__label">{g.label}</span>
                  <span className="group-toggle__count">{g.movies.length}</span>
                </button>
              </th>
            </tr>
          )}
          {open(g) &&
            g.movies.map((m) => {
              const i = index++;
              return (
                <tr
                  key={m.id}
                  data-id={m.id}
                  data-row={i}
                  title={m.path}
                  aria-selected={m.id === selectedId}
                  data-missing={m.missing || undefined}
                  data-entry={m.entry?.kind}
                  tabIndex={i === tabIndexRow ? 0 : -1}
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
              );
            })}
        </tbody>
      ))}
    </table>
  );
}
