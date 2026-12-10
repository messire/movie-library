import { AppearanceProvider, useAppearance } from "../appearance/AppearanceProvider";
import type { AppearancePrefs } from "../appearance/preferences";
import { FeaturesProvider } from "../features/FeaturesProvider";
import type { Section } from "../features/navigation";
import { resolveLayout } from "../layouts/registry";
import type { KeyValueStore } from "../platform/storage";
import type { LoadedTheme } from "../themes/registry";
import { MotionLayer } from "../slots/shell";

/** Renders the chosen layout. Feature state lives above it, in FeaturesProvider. */
function Workspace() {
  const { prefs } = useAppearance();
  const Layout = resolveLayout(prefs.layout).Component;
  return (
    <>
      <MotionLayer />
      <div className="app-root">
        <Layout />
      </div>
    </>
  );
}

export interface AppProps {
  initialPrefs: AppearancePrefs;
  initialTheme: LoadedTheme;
  initialError?: string | null;
  store: KeyValueStore;
  initialSection?: Section;
}

export function App({ initialPrefs, initialTheme, initialError, store, initialSection }: AppProps) {
  return (
    <AppearanceProvider initialPrefs={initialPrefs} initialTheme={initialTheme} initialError={initialError} store={store}>
      <FeaturesProvider initialSection={initialSection}>
        <Workspace />
      </FeaturesProvider>
    </AppearanceProvider>
  );
}
