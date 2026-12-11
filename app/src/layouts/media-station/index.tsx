// Media Station: top navigation, library with inspector, and a collapsible, resizable dock of
// active downloads at the bottom. The default layout and the fallback.
import { isBool, isNumber, useLayoutPref } from "../../appearance/layoutPrefs";
import { useNavigation } from "../../features/navigation";
import { DownloadSummarySlot, ActiveDownloadsSlot, AddDownloadSlot, DownloadListSlot, DownloadSettingsPanelSlot, DownloadsHeaderSlot } from "../../slots/downloads";
import { FolderChipsSlot, LibraryFilterSlot, LibraryGridSlot, LibraryHeaderSlot, LibraryMessagesSlot, LibraryTableSlot, SortSelect, useCardWidth, useLibraryColumns, useLibraryView } from "../../slots/library";
import { CardSize } from "../../presentation/library/CardSize";
import { InspectorPane, ViewToggle } from "../shared";
import { SettingsSlot } from "../../slots/settings";
import { NavigationSlot, SectionSwitch } from "../../slots/shell";
import { Button, IconButton, Splitter } from "../../ui/primitives";
import type { LayoutDefinition } from "../types";
import "../layouts.css";
import "./media-station.css";

const ID = "media-station";

function Dock() {
  const nav = useNavigation();
  const [collapsed, setCollapsed] = useLayoutPref(`${ID}.dockCollapsed`, false, isBool);
  const [height, setHeight] = useLayoutPref(`${ID}.dockHeight`, 190, isNumber);
  if (nav.section === "downloads") return null;
  return (
    <>
      {!collapsed && (
        <Splitter orientation="horizontal" invert value={height} min={110} max={480} onChange={setHeight} label="Высота панели загрузок" />
      )}
      <section className="ms-dock" aria-label="Панель загрузок" style={collapsed ? undefined : { height }}>
        <header className="ms-dock__bar">
          <IconButton
            icon={collapsed ? "chevronUp" : "chevronDown"}
            label={collapsed ? "Развернуть панель загрузок" : "Свернуть панель загрузок"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          />
          <div className="grow">
            <DownloadSummarySlot withLink={false} />
          </div>
          <Button size="small" icon="downloads" onClick={() => nav.go("downloads")}>
            Все загрузки
          </Button>
        </header>
        {!collapsed && (
          <div className="ms-dock__body">
            <AddDownloadSlot />
            <ActiveDownloadsSlot />
          </div>
        )}
      </section>
    </>
  );
}

function LibrarySection() {
  const [columns] = useLibraryColumns(ID);
  const [view, setView] = useLibraryView(ID, "table");
  const [cardWidth, setCardWidth] = useCardWidth(ID, 220);
  return (
    <div className="ms-library lib-section">
      <div className="ms-main">
        <LibraryHeaderSlot>
          {view === "grid" && <CardSize value={cardWidth} onChange={setCardWidth} />}
          <ViewToggle value={view} onChange={setView} />
        </LibraryHeaderSlot>
        <FolderChipsSlot />
        <LibraryFilterSlot>{view === "grid" && <SortSelect />}</LibraryFilterSlot>
        <LibraryMessagesSlot />
        {view === "table" ? (
          <LibraryTableSlot scrollKey={`${ID}.library`} columns={columns} />
        ) : (
          <LibraryGridSlot scrollKey={`${ID}.grid`} cardWidth={cardWidth} />
        )}
      </div>
      <InspectorPane layoutId={ID} withPoster={view === "grid"} />
    </div>
  );
}

function DownloadsSection() {
  return (
    <div className="ms-library">
      <div className="ms-main">
        <DownloadsHeaderSlot />
        <AddDownloadSlot />
        <DownloadListSlot scrollKey={`${ID}.downloads`} />
      </div>
      <DownloadSettingsPanelSlot />
    </div>
  );
}

function MediaStation() {
  return (
    <div className="ms-root">
      <NavigationSlot variant="top" />
      <main className="ms-content">
        <SectionSwitch
          views={{
            library: <LibrarySection />,
            downloads: <DownloadsSection />,
            settings: (
              <div className="ms-main ms-settings">
                <SettingsSlot />
              </div>
            ),
          }}
        />
      </main>
      <Dock />
    </div>
  );
}

function Preview() {
  return (
    <svg viewBox="0 0 120 68" className="layout-preview" aria-hidden>
      <rect x="1" y="1" width="118" height="66" rx="5" className="lp-frame" />
      <rect x="4" y="4" width="112" height="8" rx="2" className="lp-nav" />
      <rect x="4" y="15" width="76" height="34" rx="2" className="lp-main" />
      <rect x="83" y="15" width="33" height="34" rx="2" className="lp-side" />
      <rect x="4" y="52" width="112" height="12" rx="2" className="lp-accent" />
    </svg>
  );
}

export const mediaStation: LayoutDefinition = {
  id: ID,
  name: "Media Station",
  description: "Верхняя навигация, библиотека с инспектором и нижняя панель активных загрузок.",
  Preview,
  Component: MediaStation,
};
