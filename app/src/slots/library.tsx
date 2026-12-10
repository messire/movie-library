// Library slots: bind the library controller to shared presentation. Layouts place these; they
// hold no state of their own beyond view-local UI (menus), so any number can be re-mounted.
import type { ReactNode } from "react";
import { useLibrary } from "../features/library/LibraryController";
import { folderTree, hasFilters } from "../features/library/model";
import { useScrollMemory } from "../features/navigation";
import { useLayoutPref, isStringList } from "../appearance/layoutPrefs";
import {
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
      shown={lib.visible.length}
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

export function LibraryTableSlot({ columns = DEFAULT_COLUMNS, scrollKey }: { columns?: ColumnId[]; scrollKey: string }) {
  const lib = useLibrary();
  const scrollRef = useScrollMemory<HTMLDivElement>(scrollKey);
  const { openMenu, element } = useMovieMenu();
  if (!lib.visible.length) return <LibraryEmptySlot />;
  return (
    <div className="ui-table-wrap library-scroll" ref={scrollRef}>
      <MovieTable
        movies={lib.visible}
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
    />
  );
}
