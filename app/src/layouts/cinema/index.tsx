// Cinema: side navigation with an activity summary, a visual grid of movie cards with an
// inspector, and a separate full downloads screen.
import { useNavigation } from "../../features/navigation";
import { CardSize } from "../../presentation/library/CardSize";
import { AddDownloadSlot, DownloadListSlot, DownloadSettingsPanelSlot, DownloadSummarySlot, DownloadsHeaderSlot } from "../../slots/downloads";
import { FolderChipsSlot, LibraryFilterSlot, LibraryGridSlot, LibraryHeaderSlot, LibraryMessagesSlot, SortSelect, useCardWidth } from "../../slots/library";
import { SettingsSlot } from "../../slots/settings";
import { NavigationSlot, SectionSwitch } from "../../slots/shell";
import type { LayoutDefinition } from "../types";
import { InspectorPane, PreviewFrame } from "../shared";
import "../layouts.css";
import "./cinema.css";

const ID = "cinema";

function LibrarySection() {
  const [cardWidth, setCardWidth] = useCardWidth(ID, 160);
  return (
    <div className="ly-section lib-section">
      <div className="ly-main">
        <LibraryHeaderSlot>
          <CardSize value={cardWidth} onChange={setCardWidth} />
        </LibraryHeaderSlot>
        <LibraryFilterSlot>
          <SortSelect />
        </LibraryFilterSlot>
        <FolderChipsSlot />
        <LibraryMessagesSlot />
        <LibraryGridSlot scrollKey={`${ID}.grid`} cardWidth={cardWidth} />
      </div>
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

function ActivityCard() {
  const nav = useNavigation();
  return (
    <section className="cinema-activity ui-card" aria-label="Активность загрузок">
      <h3>Активность</h3>
      <DownloadSummarySlot stacked withLink={nav.section !== "downloads"} />
    </section>
  );
}

function Cinema() {
  return (
    <div className="ly-root cinema">
      <NavigationSlot variant="sidebar" extra={<ActivityCard />} />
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
      <rect x="4" y="4" width="22" height="60" rx="2" className="lp-nav" />
      <rect x="6" y="50" width="18" height="12" rx="2" className="lp-accent" />
      {[0, 1, 2, 3].map((c) =>
        [0, 1].map((r) => <rect key={`${c}${r}`} x={30 + c * 15} y={6 + r * 29} width="12" height="26" rx="2" className="lp-main" />),
      )}
      <rect x="92" y="4" width="24" height="60" rx="2" className="lp-side" />
    </PreviewFrame>
  );
}

export const cinema: LayoutDefinition = {
  id: ID,
  name: "Cinema",
  description: "Сетка карточек фильмов с инспектором, боковая навигация со сводкой загрузок.",
  Preview,
  Component: Cinema,
};
