// Media Station: top navigation, library with inspector, and a collapsible, resizable dock of
// active downloads at the bottom. The default layout and the fallback.
import { isBool, isNumber, useLayoutPref } from "../../appearance/layoutPrefs";
import { useNavigation } from "../../features/navigation";
import { DownloadSummarySlot, ActiveDownloadsSlot, AddDownloadSlot, DownloadListSlot, DownloadSettingsPanelSlot, DownloadsHeaderSlot } from "../../slots/downloads";
import { FolderChipsSlot, InspectorSlot, LibraryFilterSlot, LibraryHeaderSlot, LibraryMessagesSlot, LibraryTableSlot, useLibraryColumns } from "../../slots/library";
import { SettingsSlot } from "../../slots/settings";
import { NavigationSlot, SectionSwitch } from "../../slots/shell";
import { useLibrary } from "../../features/library/LibraryController";
import { Button, IconButton, Splitter } from "../../ui/primitives";
import type { LayoutDefinition } from "../types";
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
  const lib = useLibrary();
  const [columns] = useLibraryColumns(ID);
  const [width, setWidth] = useLayoutPref(`${ID}.inspectorWidth`, 360, isNumber);
  return (
    <div className="ms-library">
      <div className="ms-main">
        <LibraryHeaderSlot />
        <FolderChipsSlot />
        <LibraryFilterSlot />
        <LibraryMessagesSlot />
        <LibraryTableSlot scrollKey={`${ID}.library`} columns={columns} />
      </div>
      {lib.selected && (
        <>
          <Splitter orientation="vertical" invert value={width} min={280} max={560} onChange={setWidth} label="Ширина панели фильма" />
          <div className="ms-inspector" style={{ width }}>
            <InspectorSlot />
          </div>
        </>
      )}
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
