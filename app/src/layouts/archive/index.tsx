// Archive: side navigation, a folder tree with sub-folders, a dense sortable table with
// configurable columns and an inspector; downloads as a dense technical table; a status bar.
import { ColumnPicker } from "../../presentation/library/ColumnPicker";
import { AddDownloadSlot, DownloadSettingsPanelSlot, DownloadsHeaderSlot, DownloadTableSlot } from "../../slots/downloads";
import { FolderTreeSlot, LibraryFilterSlot, LibraryHeaderSlot, LibraryMessagesSlot, LibraryTableSlot, useLibraryColumns } from "../../slots/library";
import { SettingsSlot } from "../../slots/settings";
import { NavigationSlot, SectionSwitch, StatusSlot } from "../../slots/shell";
import type { LayoutDefinition } from "../types";
import { InspectorPane, PreviewFrame, SidePane } from "../shared";
import "../layouts.css";
import "./archive.css";

const ID = "archive";
const ARCHIVE_COLUMNS = ["title", "year", "genres", "rating", "size", "addedAt"] as const;

function LibrarySection() {
  const [columns, setColumns] = useLibraryColumns(ID, [...ARCHIVE_COLUMNS]);
  return (
    <div className="ly-section lib-section">
      <SidePane layoutId={ID} name="tree" label="Папки" initial={240}>
        <h2 className="archive-pane-title">Папки</h2>
        <FolderTreeSlot />
      </SidePane>
      <div className="ly-main">
        <LibraryHeaderSlot>
          <ColumnPicker columns={columns} onChange={setColumns} />
        </LibraryHeaderSlot>
        <LibraryFilterSlot />
        <LibraryMessagesSlot />
        <LibraryTableSlot scrollKey={`${ID}.table`} columns={columns} />
      </div>
      <InspectorPane layoutId={ID} initial={340} />
    </div>
  );
}

function DownloadsSection() {
  return (
    <div className="ly-section">
      <div className="ly-main">
        <DownloadsHeaderSlot />
        <AddDownloadSlot />
        <DownloadTableSlot scrollKey={`${ID}.downloads`} />
      </div>
      <DownloadSettingsPanelSlot />
    </div>
  );
}

function Archive() {
  return (
    <div className="ly-column archive">
      <div className="ly-root grow">
        <NavigationSlot variant="sidebar" />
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
      <StatusSlot />
    </div>
  );
}

function Preview() {
  return (
    <PreviewFrame>
      <rect x="4" y="4" width="16" height="54" rx="2" className="lp-nav" />
      <rect x="22" y="4" width="20" height="54" rx="2" className="lp-side" />
      <rect x="44" y="4" width="48" height="54" rx="2" className="lp-main" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((r) => (
        <rect key={r} x="47" y={8 + r * 6} width="42" height="2" className="lp-card" />
      ))}
      <rect x="94" y="4" width="22" height="54" rx="2" className="lp-side" />
      <rect x="4" y="60" width="112" height="4" rx="1" className="lp-accent" />
    </PreviewFrame>
  );
}

export const archive: LayoutDefinition = {
  id: ID,
  name: "Archive",
  description: "Дерево папок, плотная таблица с колонками и сортировкой, технический список загрузок.",
  Preview,
  Component: Archive,
};
