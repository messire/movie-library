import { useAppearance } from "../appearance/AppearanceProvider";
import { listLayouts } from "../layouts/registry";
import { listThemes } from "../themes/registry";
import { AppearanceSettings } from "../presentation/settings/AppearanceSettings";
import { useScrollMemory } from "../features/navigation";
import { DownloadSettingsSlot } from "./downloads";

export function AppearanceSlot() {
  const a = useAppearance();
  return (
    <AppearanceSettings
      layouts={listLayouts()}
      themes={listThemes()}
      layout={a.prefs.layout}
      theme={a.theme.def.id}
      loadingTheme={a.loadingTheme}
      themeError={a.themeError}
      density={a.prefs.density}
      animations={a.prefs.animations}
      systemReducedMotion={a.systemReducedMotion}
      onLayout={a.setLayout}
      onTheme={a.setTheme}
      onDensity={a.setDensity}
      onAnimations={a.setAnimations}
      onDismissError={a.dismissThemeError}
    />
  );
}

/** The full settings screen: appearance and download settings, the same in every layout. */
export function SettingsSlot() {
  const ref = useScrollMemory<HTMLDivElement>("settings");
  return (
    <div className="settings-screen" ref={ref}>
      <header className="view-header">
        <div className="view-header__title">
          <h1>Настройки</h1>
        </div>
      </header>
      <section className="ui-card settings-card" aria-labelledby="settings-appearance">
        <h2 id="settings-appearance">Оформление</h2>
        <AppearanceSlot />
      </section>
      <section className="ui-card settings-card" aria-labelledby="settings-downloads">
        <h2 id="settings-downloads">Загрузки</h2>
        <DownloadSettingsSlot />
      </section>
    </div>
  );
}
