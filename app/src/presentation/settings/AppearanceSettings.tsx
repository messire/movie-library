import type { Density } from "../../appearance/preferences";
import type { LayoutDefinition } from "../../layouts/types";
import type { ThemeDefinition } from "../../themes/types";
import { Alert, Checkbox, SegmentedControl } from "../../ui/primitives";

export function ThemeSwatch({ theme }: { theme: ThemeDefinition }) {
  const s = theme.swatches;
  return (
    <svg className="theme-swatch" viewBox="0 0 120 68" aria-hidden>
      <rect width="120" height="68" rx="6" fill={s.bg} />
      <rect x="6" y="6" width="24" height="56" rx="3" fill={s.surface} />
      <rect x="36" y="6" width="78" height="10" rx="3" fill={s.surface} />
      <rect x="36" y="22" width="78" height="40" rx="3" fill={s.surface} />
      <rect x="10" y="12" width="16" height="4" rx="2" fill={s.accent} />
      <rect x="10" y="20" width="14" height="3" rx="1.5" fill={s.muted} />
      <rect x="10" y="26" width="12" height="3" rx="1.5" fill={s.muted} />
      <rect x="42" y="28" width="40" height="4" rx="2" fill={s.text} />
      <rect x="42" y="37" width="60" height="3" rx="1.5" fill={s.muted} />
      <rect x="42" y="45" width="52" height="3" rx="1.5" fill={s.muted} />
      <rect x="42" y="53" width="30" height="4" rx="2" fill={s.accent} />
    </svg>
  );
}

function ChoiceGrid<T extends { id: string; name: string; description: string }>({
  label,
  items,
  value,
  pending,
  onChange,
  preview,
}: {
  label: string;
  items: T[];
  value: string;
  pending?: string | null;
  onChange: (id: string) => void;
  preview: (item: T) => React.ReactNode;
}) {
  return (
    <div className="choice-grid" role="radiogroup" aria-label={label}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="radio"
          aria-checked={it.id === value}
          aria-busy={pending === it.id || undefined}
          className="choice"
          title={it.description}
          onClick={() => onChange(it.id)}
        >
          <span className="choice__preview">{preview(it)}</span>
          <span className="choice__name">
            {it.name}
            {pending === it.id && <span className="ui-spinner" aria-label="загружается" />}
          </span>
          <span className="choice__desc small muted">{it.description}</span>
        </button>
      ))}
    </div>
  );
}

export function AppearanceSettings({
  layouts,
  themes,
  layout,
  theme,
  loadingTheme,
  themeError,
  density,
  animations,
  systemReducedMotion,
  onLayout,
  onTheme,
  onDensity,
  onAnimations,
  onDismissError,
}: {
  layouts: LayoutDefinition[];
  themes: ThemeDefinition[];
  layout: string;
  theme: string;
  loadingTheme: string | null;
  themeError: string | null;
  density: Density;
  animations: boolean;
  systemReducedMotion: boolean;
  onLayout: (id: string) => void;
  onTheme: (id: string) => void;
  onDensity: (d: Density) => void;
  onAnimations: (on: boolean) => void;
  onDismissError: () => void;
}) {
  return (
    <div className="stack appearance-settings">
      <section className="stack" aria-labelledby="appearance-layout">
        <h3 id="appearance-layout">Компоновка</h3>
        <p className="small muted">Расположение разделов и панелей. Не зависит от темы.</p>
        <ChoiceGrid label="Компоновка" items={layouts} value={layout} onChange={onLayout} preview={(l) => <l.Preview />} />
      </section>
      <section className="stack" aria-labelledby="appearance-theme">
        <h3 id="appearance-theme">Тема</h3>
        {themeError && <Alert onDismiss={onDismissError}>{themeError}</Alert>}
        <ChoiceGrid
          label="Тема"
          items={themes}
          value={theme}
          pending={loadingTheme}
          onChange={onTheme}
          preview={(t) => <ThemeSwatch theme={t} />}
        />
      </section>
      <section className="row appearance-options" aria-label="Плотность и анимации">
        <span className="small muted">Плотность</span>
        <SegmentedControl<Density>
          label="Плотность"
          value={density}
          onChange={onDensity}
          options={[
            { value: "compact", label: "Компактная" },
            { value: "standard", label: "Обычная" },
          ]}
        />
        <Checkbox checked={animations} onChange={onAnimations}>
          Анимации
        </Checkbox>
        {systemReducedMotion && (
          <span className="small muted">В системе включено уменьшение движения — анимации не воспроизводятся.</span>
        )}
      </section>
    </div>
  );
}
