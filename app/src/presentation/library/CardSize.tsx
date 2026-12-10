/** Card scale for grid layouts; a native range input, so it works with arrows and Home/End. */
export function CardSize({ value, onChange, min = 120, max = 220 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <label className="card-size small muted">
      <span className="card-size__label">Размер карточек</span>
      <input type="range" min={min} max={max} step={10} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
