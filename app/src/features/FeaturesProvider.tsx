// Composition root of feature state. Everything here sits above the layout and the theme, so
// switching either one re-renders presentation only: drafts, selection, queries and downloads
// stay where they are.
import { createContext, useContext, useState, type ReactNode } from "react";
import { DownloadsProvider } from "./downloads/DownloadsController";
import { EventBus } from "./events";
import { LibraryProvider } from "./library/LibraryController";
import { NavigationProvider, useNavigation, type Section } from "./navigation";
import { DownloadSettingsProvider } from "./settings/DownloadSettingsController";
import { PictureSettingsProvider } from "./settings/PictureSettingsController";
import { UpdateProvider } from "./settings/UpdateController";

const EventsCtx = createContext<EventBus | null>(null);

function Features({ events, children }: { events: EventBus; children: ReactNode }) {
  const { section } = useNavigation();
  return (
    <LibraryProvider active={section === "library"} events={events}>
      <DownloadsProvider events={events}>
        <DownloadSettingsProvider>
          <PictureSettingsProvider>
            <UpdateProvider>{children}</UpdateProvider>
          </PictureSettingsProvider>
        </DownloadSettingsProvider>
      </DownloadsProvider>
    </LibraryProvider>
  );
}

export function FeaturesProvider({ children, initialSection }: { children: ReactNode; initialSection?: Section }) {
  const [events] = useState(() => new EventBus());
  return (
    <EventsCtx.Provider value={events}>
      <NavigationProvider initial={initialSection}>
        <Features events={events}>{children}</Features>
      </NavigationProvider>
    </EventsCtx.Provider>
  );
}

export function useFeatureEvents(): EventBus {
  const v = useContext(EventsCtx);
  if (!v) throw new Error("FeaturesProvider is missing");
  return v;
}
