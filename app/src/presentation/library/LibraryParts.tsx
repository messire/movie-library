import { useState, type ReactNode } from "react";
import type { Folder, Movie } from "../../api";
import type { Availability, FolderNode, LibraryFilters } from "../../features/library/model";
import type { Crumb } from "../../features/library/entries";
import { hasFilters } from "../../features/library/model";
import { plural } from "../../format";
import { Icon } from "../../ui/icons";
import { Alert, Button, EmptyState, IconButton, LoadingState, Menu, SearchInput, Select, type MenuItem } from "../../ui/primitives";

export function LibraryHeader({
  count,
  shown,
  busy,
  canRescan,
  onRescan,
  onAddFolder,
  children,
  title = "Библиотека",
}: {
  count: number;
  shown: number;
  busy: boolean;
  canRescan: boolean;
  onRescan: () => void;
  onAddFolder: () => void;
  children?: ReactNode;
  title?: string;
}) {
  return (
    <header className="view-header">
      <div className="view-header__title">
        <h1>{title}</h1>
        <span className="small muted" aria-live="polite">
          {shown === count ? `${count} ${plural(count, "фильм", "фильма", "фильмов")}` : `${shown} из ${count}`}
        </span>
      </div>
      <div className="row">
        {children}
        <Button icon="refresh" onClick={onRescan} disabled={busy || !canRescan} title="Обновить: пересканировать папки">
          Обновить
        </Button>
        <Button icon="folderPlus" variant="primary" onClick={onAddFolder} disabled={busy} title="Добавить папку в библиотеку">
          Добавить папку
        </Button>
      </div>
    </header>
  );
}

const AVAILABILITY: { value: Availability; label: string }[] = [
  { value: "all", label: "Все файлы" },
  { value: "available", label: "Доступные" },
  { value: "missing", label: "Нет файла" },
];

export function FilterBar({
  search,
  onSearch,
  filters,
  genres,
  folders,
  onFilters,
  onClear,
  children,
}: {
  search: string;
  onSearch: (q: string) => void;
  filters: LibraryFilters;
  genres: { name: string; count: number }[];
  folders: Folder[];
  onFilters: (patch: Partial<LibraryFilters>) => void;
  onClear: () => void;
  children?: ReactNode;
}) {
  const sub = filters.folder?.subpath ? filters.folder : null;
  const folderValue = sub ? "sub" : filters.folder ? String(filters.folder.folderId) : "";
  return (
    <div className="filter-bar" role="search">
      <SearchInput
        className="grow"
        value={search}
        onChange={onSearch}
        label="Поиск"
        placeholder="Поиск по названию, жанру, комментарию"
      />
      <Select
        aria-label="Жанр"
        value={filters.genre ?? ""}
        onChange={(e) => onFilters({ genre: e.target.value || null })}
      >
        <option value="">Все жанры</option>
        {genres.map((g) => (
          <option key={g.name} value={g.name}>
            {g.name} ({g.count})
          </option>
        ))}
      </Select>
      {(folders.length > 1 || sub) && (
        <Select
          aria-label="Папка"
          value={folderValue}
          onChange={(e) =>
            e.target.value !== "sub" &&
            onFilters({ folder: e.target.value ? { folderId: Number(e.target.value), subpath: "" } : null })
          }
        >
          <option value="">Все папки</option>
          {sub && <option value="sub">…/{sub.subpath}</option>}
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.path}
            </option>
          ))}
        </Select>
      )}
      <Select
        aria-label="Доступность"
        value={filters.availability}
        onChange={(e) => onFilters({ availability: e.target.value as Availability })}
      >
        {AVAILABILITY.map((a) => (
          <option key={a.value} value={a.value}>
            {a.label}
          </option>
        ))}
      </Select>
      {hasFilters(filters) && (
        <Button variant="ghost" icon="close" onClick={onClear}>
          Сбросить
        </Button>
      )}
      {children}
    </div>
  );
}

export function FolderChips({
  folders,
  active,
  onFilter,
  onRemove,
}: {
  folders: Folder[];
  active: number | null;
  onFilter: (id: number | null) => void;
  onRemove: (f: Folder) => void;
}) {
  if (!folders.length) return null;
  return (
    <ul className="folder-chips" aria-label="Папки библиотеки">
      {folders.map((f) => (
        <li key={f.id} className="folder-chip" data-active={f.id === active || undefined}>
          <button
            className="folder-chip__label ellipsis"
            title={f.path}
            aria-pressed={f.id === active}
            onClick={() => onFilter(f.id === active ? null : f.id)}
          >
            <Icon name="folder" />
            <span className="ellipsis">{f.path}</span>
            <span className="muted">{f.movieCount}</span>
          </button>
          <IconButton icon="close" size="small" label={`Убрать папку ${f.path}`} onClick={() => onRemove(f)} />
        </li>
      ))}
    </ul>
  );
}

/** Library folders and their sub-folders as a keyboard-navigable tree (Archive layout). */
export function FolderTree({
  nodes,
  active,
  onFilter,
  onRemove,
  folders,
}: {
  nodes: FolderNode[];
  active: LibraryFilters["folder"];
  onFilter: (f: LibraryFilters["folder"]) => void;
  onRemove: (f: Folder) => void;
  folders: Folder[];
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const isActive = (n: FolderNode) =>
    !!active && active.folderId === n.filter.folderId && active.subpath.toLowerCase() === n.filter.subpath.toLowerCase();

  const render = (n: FolderNode, depth: number): ReactNode => {
    const open = !collapsed[n.key];
    const folder = depth === 0 ? folders.find((f) => f.id === n.filter.folderId) : undefined;
    return (
      <li
        key={n.key}
        role="treeitem"
        aria-expanded={n.children.length ? open : undefined}
        aria-selected={isActive(n)}
        aria-level={depth + 1}
      >
        <div className="tree-row" style={{ paddingLeft: depth * 14 }} data-active={isActive(n) || undefined}>
          {n.children.length ? (
            <IconButton
              icon={open ? "chevronDown" : "chevronRight"}
              size="small"
              label={open ? "Свернуть" : "Развернуть"}
              onClick={() => setCollapsed((c) => ({ ...c, [n.key]: open }))}
            />
          ) : (
            <span className="tree-row__spacer" />
          )}
          <button
            className="tree-row__label"
            title={depth === 0 ? n.label : n.filter.subpath}
            onClick={() => onFilter(isActive(n) ? null : n.filter)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" && n.children.length && !open) setCollapsed((c) => ({ ...c, [n.key]: false }));
              if (e.key === "ArrowLeft" && n.children.length && open) setCollapsed((c) => ({ ...c, [n.key]: true }));
            }}
          >
            <Icon name="folder" />
            <span className="ellipsis">{n.label}</span>
          </button>
          <span className="small muted">{n.count}</span>
          {folder && <IconButton icon="close" size="small" label={`Убрать папку ${folder.path}`} onClick={() => onRemove(folder)} />}
        </div>
        {open && n.children.length > 0 && <ul role="group">{n.children.map((c) => render(c, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <ul className="folder-tree" role="tree" aria-label="Папки библиотеки">
      {nodes.map((n) => render(n, 0))}
    </ul>
  );
}

export function LibraryMessages({
  busy,
  notice,
  error,
  onDismiss,
}: {
  busy: boolean;
  notice: string | null;
  error: string | null;
  onDismiss: () => void;
}) {
  return (
    <div className="messages" aria-live="polite">
      {busy && (
        <div className="row small muted">
          <span className="ui-spinner" aria-hidden /> Сканирую…
        </div>
      )}
      {notice && (
        <Alert tone="success" onDismiss={onDismiss}>
          {notice}
        </Alert>
      )}
      {error && <Alert onDismiss={onDismiss}>{error}</Alert>}
    </div>
  );
}

export function LibraryEmpty({
  loaded,
  folders,
  search,
  filtered,
  onAddFolder,
  onClear,
}: {
  loaded: boolean;
  folders: number;
  search: string;
  filtered: boolean;
  onAddFolder: () => void;
  onClear: () => void;
}) {
  if (!loaded) return <LoadingState text="Загружаю библиотеку…" />;
  if (folders === 0)
    return (
      <EmptyState icon="folderPlus" title="Библиотека пуста">
        <p>Добавьте папку с фильмами, чтобы увидеть их здесь.</p>
        <Button variant="primary" icon="folderPlus" onClick={onAddFolder}>
          Добавить папку
        </Button>
      </EmptyState>
    );
  if (search || filtered)
    return (
      <EmptyState icon="search" title="Ничего не нашлось">
        {filtered && (
          <Button variant="ghost" onClick={onClear}>
            Сбросить фильтры
          </Button>
        )}
      </EmptyState>
    );
  return <EmptyState icon="film" title="В папках библиотеки нет видео" />;
}

export function movieMenuItems(
  m: Movie,
  actions: { open: () => void; reveal: () => void; edit: () => void },
): MenuItem[] {
  if (m.entry?.kind === "folder") return [{ label: "Открыть папку", icon: "folder", onSelect: actions.open }];
  if (m.entry?.kind === "series")
    return [
      { label: "Смотреть с первой серии", icon: "play", onSelect: actions.open, disabled: m.missing },
      { label: "Показать в папке", icon: "reveal", onSelect: actions.reveal, disabled: m.missing },
      { label: "Свойства", icon: "info", onSelect: actions.edit },
    ];
  return [
    { label: "Открыть", icon: "play", onSelect: actions.open, disabled: m.missing },
    { label: "Показать в папке", icon: "reveal", onSelect: actions.reveal, disabled: m.missing },
    { label: "Свойства", icon: "info", onSelect: actions.edit },
  ];
}

export function useContextMenu<T>() {
  const [menu, setMenu] = useState<{ item: T; at: { x: number; y: number } } | null>(null);
  return {
    menu,
    openMenu: (item: T, at: { x: number; y: number }) => setMenu({ item, at }),
    closeMenu: () => setMenu(null),
    Menu,
  };
}

/** Where the user is when browsing by folder (#26); every step but the last goes back there. */
export function Breadcrumbs({ crumbs, onGo }: { crumbs: Crumb[]; onGo: (filter: Crumb["filter"]) => void }) {
  if (!crumbs.length) return null;
  return (
    <nav className="crumbs" aria-label="Путь по папкам">
      <ol>
        {crumbs.map((c, i) => (
          <li key={`${i}:${c.label}`}>
            {i > 0 && <Icon name="chevronRight" />}
            {i === crumbs.length - 1 ? (
              <span className="crumbs__current ellipsis" aria-current="location" title={c.label}>
                <Icon name="folder" />
                {c.label}
              </span>
            ) : (
              <button type="button" className="crumbs__link ellipsis" title={c.label} onClick={() => onGo(c.filter)}>
                {c.label}
              </button>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
