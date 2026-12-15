import { useAppearance } from "../appearance/AppearanceProvider";
import { listLayouts } from "../layouts/registry";
import { listThemes } from "../themes/registry";
import { AppearanceSettings } from "../presentation/settings/AppearanceSettings";
import { useScrollMemory } from "../features/navigation";
import { DownloadSettingsSlot } from "./downloads";
import { usePictureSettingsForm } from "../features/settings/PictureSettingsController";
import { PictureSettingsForm } from "../presentation/settings/PictureSettings";
import { useUpdates } from "../features/settings/UpdateController";
import { UpdateSettingsForm } from "../presentation/settings/UpdateSettings";

export function UpdateSettingsSlot() {
  const u = useUpdates();
  return (
    <UpdateSettingsForm
      status={u.status}
      update={u.update}
      checked={u.checked}
      checking={u.checking}
      saving={u.saving}
      installing={u.installing}
      progress={u.progress}
      error={u.error}
      onChannel={(c) => void u.setChannel(c)}
      onAutoCheck={(on) => void u.setAutoCheck(on)}
      onCheck={() => void u.check()}
      onInstall={() => void u.install()}
    />
  );
}

export function PictureSettingsSlot() {
  const s = usePictureSettingsForm();
  return (
    <PictureSettingsForm
      status={s.status}
      path={s.path}
      pathDirty={s.pathDirty}
      saving={s.saving}
      error={s.error}
      onAutoFrames={(on) => void s.setAutoFrames(on)}
      onPath={s.setPath}
      onChoosePath={() => void s.choosePath()}
      onSavePath={() => void s.savePath()}
    />
  );
}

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

/** The full settings screen: appearance, movie pictures, downloads and updates, the same in every layout. */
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
      <section className="ui-card settings-card" aria-labelledby="settings-pictures">
        <h2 id="settings-pictures">Картинки фильмов</h2>
        <PictureSettingsSlot />
      </section>
      <section className="ui-card settings-card" aria-labelledby="settings-downloads">
        <h2 id="settings-downloads">Загрузки</h2>
        <DownloadSettingsSlot />
      </section>
      <section className="ui-card settings-card" aria-labelledby="settings-updates">
        <h2 id="settings-updates">Обновления</h2>
        <UpdateSettingsSlot />
      </section>
    </div>
  );
}
