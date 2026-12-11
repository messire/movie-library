// Noir (Dashboard), id "showcase": icon rail, a home screen of collections from existing data,
// a random available movie, a summary of active downloads, and a way into the full catalog.
// The id is "showcase" so this layout is never confused with the Noir theme.
import { useLibrary } from "../../features/library/LibraryController";
import { useNavigation } from "../../features/navigation";
import { CardSize } from "../../presentation/library/CardSize";
import { ActiveDownloadsSlot, AddDownloadSlot, DownloadListSlot, DownloadSettingsPanelSlot, DownloadSummarySlot, DownloadsHeaderSlot } from "../../slots/downloads";
import {
  DashboardSlot,
  FolderChipsSlot,
  LibraryFilterSlot,
  LibraryGridSlot,
  LibraryHeaderSlot,
  LibraryMessagesSlot,
  RandomMovieButton,
  SortSelect,
  useCardWidth,
} from "../../slots/library";
import { SettingsSlot } from "../../slots/settings";
import { NavigationSlot, SectionSwitch } from "../../slots/shell";
import { Button, SearchInput } from "../../ui/primitives";
import type { LayoutDefinition } from "../types";
import { InspectorPane, PreviewFrame } from "../shared";
import "../layouts.css";
import "./showcase.css";

const ID = "showcase";

function Home({ cardWidth }: { cardWidth: number }) {
  const lib = useLibrary();
  const nav = useNavigation();
  return (
    <div className="ly-main showcase-home">
      <header className="showcase-hero">
        <div className="stack">
          <h1>Главная</h1>
          <span className="small muted">Подборки из вашей библиотеки</span>
        </div>
        <SearchInput
          className="showcase-search"
          label="Поиск по каталогу"
          placeholder="Найти в каталоге"
          value={lib.search}
          onChange={(q) => {
            lib.setSearch(q);
            if (q) nav.setLibraryMode("catalog");
          }}
        />
        <RandomMovieButton />
        <Button variant="primary" icon="grid" onClick={() => nav.setLibraryMode("catalog")}>
          Весь каталог
        </Button>
      </header>
      <LibraryMessagesSlot />
      <section className="showcase-activity ui-card" aria-label="Активные загрузки">
        <DownloadSummarySlot />
        <ActiveDownloadsSlot limit={3} />
      </section>
      <DashboardSlot cardWidth={cardWidth} scrollKey={`${ID}.home`} />
    </div>
  );
}

function Catalog({ cardWidth, setCardWidth }: { cardWidth: number; setCardWidth: (v: number) => void }) {
  const nav = useNavigation();
  return (
    <div className="ly-main">
      <LibraryHeaderSlot title="Каталог">
        <Button icon="home" variant="ghost" onClick={() => nav.setLibraryMode("dashboard")}>
          Главная
        </Button>
        <RandomMovieButton />
        <CardSize value={cardWidth} onChange={setCardWidth} />
      </LibraryHeaderSlot>
      <LibraryFilterSlot>
        <SortSelect />
      </LibraryFilterSlot>
      <FolderChipsSlot />
      <LibraryMessagesSlot />
      <LibraryGridSlot scrollKey={`${ID}.catalog`} cardWidth={cardWidth} />
    </div>
  );
}

function LibrarySection() {
  const nav = useNavigation();
  const [cardWidth, setCardWidth] = useCardWidth(ID, 220);
  return (
    <div className="ly-section lib-section">
      {nav.libraryMode === "dashboard" ? <Home cardWidth={cardWidth} /> : <Catalog cardWidth={cardWidth} setCardWidth={setCardWidth} />}
      <InspectorPane layoutId={ID} withPoster />
    </div>
  );
}

function DownloadsSection() {
  return (
    <div className="ly-section">
      <div className="ly-main">
        <DownloadsHeaderSlot />
        <AddDownloadSlot />
        <DownloadListSlot scrollKey={`${ID}.downloads`} />
      </div>
      <DownloadSettingsPanelSlot />
    </div>
  );
}

function Showcase() {
  return (
    <div className="ly-root showcase">
      <NavigationSlot variant="rail" />
      <main className="ly-content">
        <SectionSwitch
          views={{
            library: <LibrarySection />,
            downloads: <DownloadsSection />,
            settings: (
              <div className="ly-main ly-main--scroll">
                <SettingsSlot />
              </div>
            ),
          }}
        />
      </main>
    </div>
  );
}

function Preview() {
  return (
    <PreviewFrame>
      <rect x="4" y="4" width="8" height="60" rx="2" className="lp-nav" />
      <rect x="15" y="4" width="101" height="9" rx="2" className="lp-accent" />
      {[0, 1].map((r) =>
        [0, 1, 2, 3, 4, 5].map((c) => <rect key={`${r}${c}`} x={15 + c * 17} y={17 + r * 24} width="14" height="20" rx="2" className="lp-main" />),
      )}
    </PreviewFrame>
  );
}

export const showcase: LayoutDefinition = {
  id: ID,
  name: "Noir (Dashboard)",
  description: "Главная с подборками, случайный фильм, сводка загрузок, иконная навигация и полный каталог.",
  Preview,
  Component: Showcase,
};
