import { useState } from "react";
import { Button, Menu } from "../../ui/primitives";
import { COLUMNS, type ColumnId } from "./MovieTable";

/** Chooses visible table columns; the title column always stays. */
export function ColumnPicker({ columns, onChange }: { columns: ColumnId[]; onChange: (c: ColumnId[]) => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <Button
        icon="table"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}
      >
        Колонки
      </Button>
      {at && (
        <Menu
          label="Колонки таблицы"
          at={at}
          onClose={() => setAt(null)}
          items={COLUMNS.filter((c) => c.id !== "title").map((c) => {
            const on = columns.includes(c.id);
            return {
              label: c.label,
              checked: on,
              onSelect: () =>
                onChange(on ? columns.filter((x) => x !== c.id) : COLUMNS.map((x) => x.id).filter((x) => x === c.id || columns.includes(x))),
            };
          })}
        />
      )}
    </>
  );
}
