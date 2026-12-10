// Small structural helpers shared by layouts. Structure only; no feature logic.
import type { ReactNode } from "react";
import { isNumber, useLayoutPref } from "../appearance/layoutPrefs";
import { useLibrary } from "../features/library/LibraryController";
import { InspectorSlot } from "../slots/library";
import { SegmentedControl, Splitter } from "../ui/primitives";

/** Right-hand inspector with a persisted, keyboard-resizable width. Renders only with a selection. */
export function InspectorPane({ layoutId, withPoster, initial = 360 }: { layoutId: string; withPoster?: boolean; initial?: number }) {
  const lib = useLibrary();
  const [width, setWidth] = useLayoutPref(`${layoutId}.inspectorWidth`, initial, isNumber);
  if (!lib.selected) return null;
  return (
    <>
      <Splitter orientation="vertical" invert value={width} min={280} max={560} onChange={setWidth} label="Ширина панели фильма" />
      <div className="pane pane--inspector" style={{ width }}>
        <InspectorSlot withPoster={withPoster} />
      </div>
    </>
  );
}

/** Left pane with a persisted width (folder tree etc.). */
export function SidePane({ layoutId, name, label, initial, children }: { layoutId: string; name: string; label: string; initial: number; children: ReactNode }) {
  const [width, setWidth] = useLayoutPref(`${layoutId}.${name}Width`, initial, isNumber);
  return (
    <>
      <div className="pane pane--side" style={{ width }} aria-label={label} role="region">
        {children}
      </div>
      <Splitter orientation="vertical" value={width} min={180} max={480} onChange={setWidth} label={`Ширина: ${label}`} />
    </>
  );
}

export function ViewToggle({ value, onChange }: { value: "table" | "grid"; onChange: (v: "table" | "grid") => void }) {
  return (
    <SegmentedControl<"table" | "grid">
      label="Вид библиотеки"
      value={value}
      onChange={onChange}
      options={[
        { value: "table", label: "Таблица", icon: "list", iconOnly: true },
        { value: "grid", label: "Карточки", icon: "grid", iconOnly: true },
      ]}
    />
  );
}

export function PreviewFrame({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 120 68" className="layout-preview" aria-hidden>
      <rect x="1" y="1" width="118" height="66" rx="5" className="lp-frame" />
      {children}
    </svg>
  );
}
