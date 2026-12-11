/** Range of the card width, px. Cards hold a 16:9 picture, so they are wider than tall. */
export const CARD_MIN = 160;
export const CARD_MAX = 360;

/** Card scale for grid layouts; a native range input, so it works with arrows and Home/End. */
export function CardSize({ value, onChange, min = CARD_MIN, max = CARD_MAX }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <label className="card-size small muted">
      <span className="card-size__label">Размер карточек</span>
      <input type="range" min={min} max={max} step={10} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
