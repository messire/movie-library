import type { Movie } from "../../api";
import type { Collection } from "../../features/library/model";
import { Button } from "../../ui/primitives";
import { MovieGrid } from "./MovieGrid";

/** Dashboard: collections built from existing data, each with a way into the full catalog. */
export function Dashboard({
  collections,
  selectedId,
  onSelect,
  onOpen,
  onContextMenu,
  onShowAll,
  cardWidth,
}: {
  collections: Collection[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onOpen: (id: number) => void;
  onContextMenu: (m: Movie, at: { x: number; y: number }) => void;
  onShowAll: (c: Collection) => void;
  cardWidth: number;
}) {
  return (
    <div className="dashboard">
      {collections.map((c) => (
        <section key={c.id} className="collection" aria-labelledby={`col-${c.id}`}>
          <header className="collection__header">
            <h2 id={`col-${c.id}`}>{c.title}</h2>
            <Button size="small" variant="ghost" icon="chevronRight" onClick={() => onShowAll(c)}>
              Все в каталоге
            </Button>
          </header>
          <MovieGrid
            row
            label={c.title}
            movies={c.movies}
            selectedId={selectedId}
            onSelect={onSelect}
            onOpen={onOpen}
            onContextMenu={onContextMenu}
            cardWidth={cardWidth}
          />
        </section>
      ))}
    </div>
  );
}
