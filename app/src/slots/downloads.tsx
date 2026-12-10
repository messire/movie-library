// Download slots. Each one subscribes to the single shared feed of the downloads controller, so
// a dock, a summary and the full list on screen together still make one poll.
import { useDownloads, useDownloadsFeed, FAST_POLL, SLOW_POLL } from "../features/downloads/DownloadsController";
import { useDownloadSettingsForm } from "../features/settings/DownloadSettingsController";
import { useNavigation, useScrollMemory } from "../features/navigation";
import {
  ActiveDownloadRow,
  AddDownloadForm,
  DownloadCard,
  DownloadSettingsForm,
  DownloadsEmpty,
  DownloadSummaryView,
  downloadMenuItems,
  type DownloadActions,
} from "../presentation/downloads/DownloadParts";
import { Alert, Button, Menu, Panel } from "../ui/primitives";
import { useState } from "react";
import { DownloadTable } from "../presentation/downloads/DownloadTable";
import type { DownloadVM } from "../features/downloads/model";

export const SETTINGS_PANEL = "download-settings";

export function useDownloadActions(): DownloadActions {
  const d = useDownloads();
  return { pause: d.pause, resume: d.resume, remove: d.remove, open: d.open, reveal: d.reveal };
}

export function DownloadsHeaderSlot({ title = "Загрузки" }: { title?: string }) {
  const nav = useNavigation();
  const open = !!nav.panels[SETTINGS_PANEL];
  return (
    <header className="view-header">
      <div className="view-header__title">
        <h1>{title}</h1>
      </div>
      <Button icon="settings" aria-pressed={open} onClick={() => nav.setPanel(SETTINGS_PANEL, !open)}>
        Настройки загрузок
      </Button>
    </header>
  );
}

export function AddDownloadSlot() {
  const d = useDownloads();
  return (
    <>
      <AddDownloadForm link={d.link} adding={d.adding} onLink={d.setLink} onSubmit={d.submitLink} onTorrentFile={d.addTorrentFiles} />
      {d.error && <Alert onDismiss={d.dismissError}>{d.error}</Alert>}
    </>
  );
}

export function DownloadListSlot({ scrollKey }: { scrollKey: string }) {
  const d = useDownloadsFeed(FAST_POLL);
  const actions = useDownloadActions();
  const ref = useScrollMemory<HTMLDivElement>(scrollKey);
  if (!d.vms.length) return <DownloadsEmpty loaded={d.loaded} />;
  return (
    <div className="downloads-scroll" ref={ref}>
      <ul className="download-list" aria-label="Загрузки">
        {d.vms.map((vm) => (
          <DownloadCard key={vm.id} vm={vm} actions={actions} />
        ))}
      </ul>
    </div>
  );
}

export function DownloadSummarySlot({ withLink = true, stacked }: { withLink?: boolean; stacked?: boolean }) {
  const d = useDownloadsFeed(SLOW_POLL);
  const nav = useNavigation();
  return <DownloadSummaryView stacked={stacked} summary={d.summary} onOpenDownloads={withLink ? () => nav.go("downloads") : undefined} />;
}

export function DownloadSettingsSlot() {
  const s = useDownloadSettingsForm();
  return (
    <DownloadSettingsForm
      draft={s.draft}
      limit={s.limit}
      limitValid={s.limitValid}
      dirty={s.dirty}
      saving={s.saving}
      saved={s.saved}
      error={s.error}
      onUpdate={s.update}
      onLimit={s.setLimit}
      onChooseDir={() => void s.chooseDir()}
      onSave={() => void s.save()}
      onDiscard={s.discard}
    />
  );
}

/** The side drawer with download settings, opened from the downloads header. */
export function DownloadSettingsPanelSlot() {
  const nav = useNavigation();
  if (!nav.panels[SETTINGS_PANEL]) return null;
  return (
    <Panel
      as="aside"
      className="side-panel"
      label="Настройки загрузок"
      title="Настройки загрузок"
      actions={<Button variant="ghost" icon="close" onClick={() => nav.setPanel(SETTINGS_PANEL, false)}>Закрыть</Button>}
    >
      <DownloadSettingsSlot />
    </Panel>
  );
}

/** Compact live rows of unfinished downloads, for docks and dashboards. Same data and actions. */
export function ActiveDownloadsSlot({ limit, emptyText = "Активных загрузок нет" }: { limit?: number; emptyText?: string }) {
  const d = useDownloadsFeed(FAST_POLL);
  const actions = useDownloadActions();
  const active = d.vms.filter((vm) => vm.state !== "completed" && vm.state !== "seeding");
  const shown = limit ? active.slice(0, limit) : active;
  if (!shown.length) return <p className="small muted active-downloads__empty">{d.loaded ? emptyText : "Загружаю…"}</p>;
  return (
    <ul className="active-downloads" aria-label="Активные загрузки">
      {shown.map((vm) => (
        <ActiveDownloadRow key={vm.id} vm={vm} actions={actions} />
      ))}
      {limit && active.length > limit && <li className="small muted">и ещё {active.length - limit}</li>}
    </ul>
  );
}

export function DownloadTableSlot({ scrollKey }: { scrollKey: string }) {
  const d = useDownloadsFeed(FAST_POLL);
  const actions = useDownloadActions();
  const ref = useScrollMemory<HTMLDivElement>(scrollKey);
  const [menu, setMenu] = useState<{ vm: DownloadVM; at: { x: number; y: number } } | null>(null);
  if (!d.vms.length) return <DownloadsEmpty loaded={d.loaded} />;
  return (
    <div className="ui-table-wrap downloads-scroll library-scroll" ref={ref}>
      <DownloadTable vms={d.vms} actions={actions} onContextMenu={(vm, at) => setMenu({ vm, at })} />
      {menu && (
        <Menu label={`Действия: ${menu.vm.title}`} at={menu.at} onClose={() => setMenu(null)} items={downloadMenuItems(menu.vm, actions)} />
      )}
    </div>
  );
}
