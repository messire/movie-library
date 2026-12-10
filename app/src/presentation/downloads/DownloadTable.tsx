import type { MouseEvent } from "react";
import type { DownloadVM } from "../../features/downloads/model";
import { useRenderers } from "../../themes/renderers";
import { DownloadButtons, type DownloadActions } from "./DownloadParts";

/** Dense technical table of downloads: every field the backend reports, actions always visible. */
export function DownloadTable({
  vms,
  actions,
  onContextMenu,
}: {
  vms: DownloadVM[];
  actions: DownloadActions;
  onContextMenu: (vm: DownloadVM, at: { x: number; y: number }) => void;
}) {
  const { DownloadProgress, DownloadStatus } = useRenderers();
  return (
    <table className="ui-table download-table" aria-label="Загрузки">
      <thead>
        <tr>
          <th>Имя</th>
          <th>Тип</th>
          <th>Статус</th>
          <th>Прогресс</th>
          <th className="num">Получено / размер</th>
          <th className="num">Скорость</th>
          <th className="num">Осталось</th>
          <th className="num" title="Пиры (торрент) или соединения (HTTP)">Связи</th>
          <th>Действия</th>
        </tr>
      </thead>
      <tbody>
        {vms.map((vm) => (
          <tr
            key={vm.id}
            data-state={vm.state}
            tabIndex={0}
            onContextMenu={(e: MouseEvent) => {
              e.preventDefault();
              onContextMenu(vm, { x: e.clientX, y: e.clientY });
            }}
            onKeyDown={(e) => {
              if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                onContextMenu(vm, { x: r.left + 24, y: r.bottom });
              }
            }}
          >
            <td className="download-table__name" title={vm.location}>
              <div className="ellipsis">{vm.title}</div>
              {vm.error && <div className="small download-error ellipsis" title={vm.error}>{vm.error}</div>}
            </td>
            <td>{vm.kindLabel}</td>
            <td>
              <DownloadStatus vm={vm} />
            </td>
            <td className="download-table__progress">
              <DownloadProgress state={vm.state} value={vm.percent} indeterminate={vm.indeterminate} label={`Прогресс: ${vm.title}`} />
              <span className="small mono">{vm.percent === null ? "?" : `${Math.floor(vm.percent)}%`}</span>
            </td>
            <td className="num mono">
              {vm.downloadedText} / {vm.totalText ?? "?"}
            </td>
            <td className="num mono">{vm.speedText ?? (vm.state === "running" || vm.state === "metadata" ? "измеряется" : "—")}</td>
            <td className="num mono">{vm.etaText ?? "—"}</td>
            <td className="num mono" title={vm.connectionsText ?? undefined}>
              {vm.connectionsText ? vm.connectionsText.replace(/^\D+: /, "") : "—"}
            </td>
            <td>
              <DownloadButtons vm={vm} actions={actions} compact />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
