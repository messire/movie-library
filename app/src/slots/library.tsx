// Library slots: bind the library controller to shared presentation. Layouts place these; they
// hold no state of their own beyond view-local UI (menus), so any number can be re-mounted.
import type { ReactNode } from "react";
import { useLibrary } from "../features/library/LibraryController";
import { collections, folderTree, hasFilters, type GroupBy, type SortDir, type SortKey } from "../features/library/model";
import { useNavigation, useScrollMemory } from "../features/navigation";
import { useLayoutPref, isNumber, isStringList, oneOf } from "../appearance/layoutPrefs";
import { GroupedMovieGrid, MovieGrid } from "../presentation/library/MovieGrid";
import { CARD_MAX, CARD_MIN } from "../presentation/library/CardSize";
import { Dashboard } from "../presentation/library/Dashboard";
import { Button, Checkbox, Select } from "../ui/primitives";
import {
  Breadcrumbs,
  FilterBar,
  FolderChips,
  FolderTree,
  LibraryEmpty,
  LibraryHeader,
  LibraryMessages,
  movieMenuItems,
  useContextMenu,
} from "../presentation/library/LibraryParts";
import { DEFAULT_COLUMNS, MovieTable, type ColumnId } from "../presentation/library/MovieTable";
import { MovieInspector } from "../presentation/library/MovieInspector";
import type { Movie } from "../api";

export function LibraryHeaderSlot({ children, title }: { children?: ReactNode; title?: string }) {
  const lib = useLibrary();
  return (
    <LibraryHeader
      title={title}
      count={lib.movies.length}
      shown={lib.shownCount}
      busy={lib.busy}
      canRescan={lib.folders.length > 0}
      onRescan={lib.rescan}
      onAddFolder={lib.addFolder}
    >
      {children}
    </LibraryHeader>
  );
}

export function LibraryFilterSlot({ children }: { children?: ReactNode }) {
  const lib = useLibrary();
  if (!lib.folders.length) return null;
  return (
    <FilterBar
      search={lib.search}
      onSearch={lib.setSearch}
      filters={lib.filters}
      genres={lib.genres}
      folders={lib.folders}
      onFilters={lib.setFilters}
      onClear={lib.clearFilters}
    >
      <GroupSelect />
      <Checkbox checked={lib.collapseSeries} onChange={lib.setCollapseSeries}>
        Сериалы одной карточкой
      </Checkbox>
      {children}
    </FilterBar>
  );
}

export function FolderChipsSlot() {
  const lib = useLibrary();
  return (
    <FolderChips
      folders={lib.folders}
      active={lib.filters.folder && !lib.filters.folder.subpath ? lib.filters.folder.folderId : null}
      onFilter={(id) => lib.setFilters({ folder: id === null ? null : { folderId: id, subpath: "" } })}
      onRemove={lib.removeFolder}
    />
  );
}

export function FolderTreeSlot() {
  const lib = useLibrary();
  return (
    <FolderTree
      nodes={folderTree(lib.folders, lib.movies)}
      folders={lib.folders}
      active={lib.filters.folder}
      onFilter={(folder) => lib.setFilters({ folder })}
      onRemove={lib.removeFolder}
    />
  );
}

export function LibraryMessagesSlot() {
  const lib = useLibrary();
  return <LibraryMessages busy={lib.busy} notice={lib.notice} error={lib.error} onDismiss={lib.dismissMessages} />;
}

export function LibraryEmptySlot() {
  const lib = useLibrary();
  return (
    <LibraryEmpty
      loaded={lib.loaded}
      folders={lib.folders.length}
      search={lib.search}
      filtered={hasFilters(lib.filters)}
      onAddFolder={lib.addFolder}
      onClear={lib.clearFilters}
    />
  );
}

/** Context menu shared by every movie list (table, grid, collections). */
export function useMovieMenu() {
  const lib = useLibrary();
  const { menu, openMenu, closeMenu, Menu } = useContextMenu<Movie>();
  const element = menu && (
    <Menu
      label={`Действия: ${menu.item.title}`}
      at={menu.at}
      onClose={closeMenu}
      items={movieMenuItems(menu.item, {
        open: () => lib.openMovie(menu.item.id),
        reveal: () => lib.revealMovie(menu.item.id),
        edit: () => lib.select(menu.item.id),
      })}
    />
  );
  return { openMenu, element };
}

export const isColumns = (v: unknown): v is ColumnId[] => isStringList(v) && v.includes("title");

export function useLibraryColumns(layoutId: string, fallback: ColumnId[] = DEFAULT_COLUMNS) {
  return useLayoutPref<ColumnId[]>(`${layoutId}.columns`, fallback, isColumns);
}

/** Year and genre views show group headers; the flat list and folder browsing do not. */
const isGrouped = (g: GroupBy) => g === "year" || g === "genre";

/** The folder path while browsing by folder (#26). */
export function CrumbsSlot() {
  const lib = useLibrary();
  if (!lib.crumbs) return null;
  return <Breadcrumbs crumbs={lib.crumbs} onGo={(folder) => lib.setFilters({ folder })} />;
}

export function LibraryTableSlot({ columns = DEFAULT_COLUMNS, scrollKey }: { columns?: ColumnId[]; scrollKey: string }) {
  const lib = useLibrary();
  const scrollRef = useScrollMemory<HTMLDivElement>(scrollKey);
  const { openMenu, element } = useMovieMenu();
  if (!lib.visible.length)
    return (
      <>
        <CrumbsSlot />
        <LibraryEmptySlot />
      </>
    );
  return (
    <>
      <CrumbsSlot />
      <div className="ui-table-wrap library-scroll" ref={scrollRef}>
        <MovieTable
          movies={lib.visible}
          groups={isGrouped(lib.groupBy) ? lib.groups : undefined}
          collapsed={lib.collapsed}
          onToggleGroup={lib.toggleGroup}
          columns={columns}
          selectedId={lib.selectedId}
          sort={lib.sort}
          onSort={lib.toggleSort}
          onSelect={lib.select}
          onOpen={lib.openMovie}
          onContextMenu={openMenu}
        />
        {element}
      </div>
    </>
  );
}

export function InspectorSlot({ withPoster }: { withPoster?: boolean }) {
  const lib = useLibrary();
  const m = lib.selected;
  if (!m) return null;
  return (
    <MovieInspector
      key={m.id}
      movie={m}
      editor={lib.editor(m)}
      withPoster={withPoster}
      onEdit={(patch) => lib.editDraft(m, patch)}
      onSave={() => void lib.saveDraft(m)}
      onReset={() => lib.resetDraft(m.id)}
      onOpen={() => void lib.openMovie(m.id)}
      onReveal={() => void lib.revealMovie(m.id)}
      onClose={() => lib.select(null)}
      picture={lib.picture(m.id)}
      onNewFrame={() => void lib.newFrame(m.id)}
      onChoosePicture={() => void lib.choosePicture(m.id)}
      onResetPicture={() => void lib.resetPicture(m.id)}
      onOpenEpisode={(id) => void lib.openMovie(id)}
    />
  );
}

/** Card width of a layout. Widths saved before cards became landscape (#24) are raised to the minimum. */
export function useCardWidth(layoutId: string, fallback = 220): [number, (v: number) => void] {
  const [v, set] = useLayoutPref<number>(`${layoutId}.cardWidth`, fallback, isNumber);
  return [Math.min(CARD_MAX, Math.max(CARD_MIN, v)), set];
}
export const useLibraryView = (layoutId: string, fallback: "table" | "grid") =>
  useLayoutPref<"table" | "grid">(`${layoutId}.libraryView`, fallback, oneOf("table", "grid"));

export function LibraryGridSlot({ scrollKey, cardWidth }: { scrollKey: string; cardWidth: number }) {
  const lib = useLibrary();
  const scrollRef = useScrollMemory<HTMLDivElement>(scrollKey);
  const { openMenu, element } = useMovieMenu();
  if (!lib.visible.length)
    return (
      <>
        <CrumbsSlot />
        <LibraryEmptySlot />
      </>
    );
  return (
    <>
      <CrumbsSlot />
      <div className="library-scroll library-scroll--grid" ref={scrollRef}>
        {!isGrouped(lib.groupBy) ? (
          <MovieGrid
            movies={lib.visible}
            selectedId={lib.selectedId}
            onSelect={lib.select}
            onOpen={lib.openMovie}
            onContextMenu={openMenu}
            cardWidth={cardWidth}
          />
        ) : (
          <GroupedMovieGrid
            groups={lib.groups}
            collapsed={lib.collapsed}
            onToggleGroup={lib.toggleGroup}
            selectedId={lib.selectedId}
            onSelect={lib.select}
            onOpen={lib.openMovie}
            onContextMenu={openMenu}
            cardWidth={cardWidth}
          />
        )}
        {element}
      </div>
    </>
  );
}

export function RandomMovieButton() {
  const lib = useLibrary();
  const nav = useNavigation();
  return (
    <Button
      icon="shuffle"
      disabled={!lib.movies.some((m) => !m.missing)}
      onClick={() => {
        lib.selectRandom();
        nav.setLibraryMode("catalog");
      }}
    >
      Случайный фильм
    </Button>
  );
}

export function SortSelect() {
  const lib = useLibrary();
  return (
    <Select
      aria-label="Сортировка"
      value={`${lib.sort.key}:${lib.sort.dir}`}
      onChange={(e) => {
        const [key, dir] = e.target.value.split(":") as [SortKey, SortDir];
        lib.setSort({ key, dir });
      }}
    >
      {SORTS.map((s) => (
        <option key={s.value} value={s.value}>
          {s.label}
        </option>
      ))}
    </Select>
  );
}

const GROUPINGS: { value: GroupBy; label: string }[] = [
  { value: "none", label: "Без группировки" },
  { value: "year", label: "По годам" },
  { value: "genre", label: "По жанрам" },
  { value: "folder", label: "По папкам" },
];

/** Grouping of the list (#25); in the filter bar of every layout. */
export function GroupSelect() {
  const lib = useLibrary();
  return (
    <Select aria-label="Группировка" value={lib.groupBy} onChange={(e) => lib.setGroupBy(e.target.value as GroupBy)}>
      {GROUPINGS.map((g) => (
        <option key={g.value} value={g.value}>
          {g.label}
        </option>
      ))}
    </Select>
  );
}

const SORTS: { value: `${SortKey}:${SortDir}`; label: string }[] = [
  { value: "title:asc", label: "По названию" },
  { value: "addedAt:desc", label: "Сначала новые" },
  { value: "rating:desc", label: "По оценке" },
  { value: "year:desc", label: "По году, новые" },
  { value: "year:asc", label: "По году, старые" },
  { value: "size:desc", label: "По размеру" },
];

export function DashboardSlot({ cardWidth, scrollKey }: { cardWidth: number; scrollKey: string }) {
  const lib = useLibrary();
  const nav = useNavigation();
  const scrollRef = useScrollMemory<HTMLDivElement>(scrollKey);
  const { openMenu, element } = useMovieMenu();
  const list = collections(lib.movies);
  if (!list.length) return <LibraryEmptySlot />;
  return (
    <div className="library-scroll library-scroll--dashboard" ref={scrollRef}>
      <Dashboard
        collections={list}
        selectedId={lib.selectedId}
        onSelect={lib.select}
        onOpen={lib.openMovie}
        onContextMenu={openMenu}
        cardWidth={cardWidth}
        onShowAll={(c) => {
          lib.clearFilters();
          if (c.catalog.filters) lib.setFilters(c.catalog.filters);
          if (c.catalog.sort) lib.setSort(c.catalog.sort);
          nav.setLibraryMode("catalog");
        }}
      />
      {element}
    </div>
  );
}
