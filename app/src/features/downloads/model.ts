// Pure download view models: one place that turns backend records into what every list, table,
// dock and summary shows, so all layouts agree on states, numbers and wording.
import type { Download } from "../../api";
import { formatBytes, formatDuration } from "../../format";
import type { IconName } from "../../ui/icons";
import type { Tone } from "../../ui/primitives";

/** Backend status, plus "metadata" (torrent looking for peers/metadata) and "seeding". */
export type DisplayState = "queued" | "metadata" | "running" | "paused" | "failed" | "completed" | "seeding";

export const STATE_LABEL: Record<DisplayState, string> = {
  queued: "В очереди",
  metadata: "Поиск метаданных",
  running: "Загружается",
  paused: "Пауза",
  failed: "Ошибка",
  completed: "Готово",
  seeding: "Готово, раздаётся",
};

const STATE_TONE: Record<DisplayState, Tone> = {
  queued: "neutral",
  metadata: "info",
  running: "info",
  paused: "warning",
  failed: "danger",
  completed: "success",
  seeding: "success",
};

const STATE_ICON: Record<DisplayState, IconName> = {
  queued: "queue",
  metadata: "search",
  running: "downloads",
  paused: "pause",
  failed: "alert",
  completed: "check",
  seeding: "seed",
};

export interface DownloadVM {
  id: number;
  kind: Download["kind"];
  kindLabel: string;
  title: string;
  /** Full path or source, for tooltips. */
  location: string;
  state: DisplayState;
  stateLabel: string;
  tone: Tone;
  icon: IconName;
  /** 0..100, or null while the total size is unknown. */
  percent: number | null;
  indeterminate: boolean;
  downloadedText: string;
  totalText: string | null;
  /** Null when there is no measurement yet (not "0 B/s"). */
  speedText: string | null;
  etaText: string | null;
  /** Peers for torrents, connections for HTTP; null when not running. */
  connectionsText: string | null;
  error: string | null;
  canPause: boolean;
  canResume: boolean;
  resumeLabel: string;
  canOpen: boolean;
  active: boolean;
}

export function displayState(d: Download): DisplayState {
  if (d.status === "completed") return d.kind === "torrent" ? "seeding" : "completed";
  if (d.status === "running" && d.kind === "torrent" && d.total === null) return "metadata";
  return d.status;
}

export function toViewModel(d: Download): DownloadVM {
  const state = displayState(d);
  const running = d.status === "running";
  const percent =
    d.status === "completed" ? 100 : d.total ? Math.min(100, (d.downloaded / d.total) * 100) : null;
  const measured = running && (d.speed > 0 || d.downloaded > 0);
  const eta = running && d.total && d.speed > 0 ? (d.total - d.downloaded) / d.speed : null;
  return {
    id: d.id,
    kind: d.kind,
    kindLabel: d.kind === "torrent" ? "Торрент" : "HTTP",
    title: d.name ?? d.source,
    location: d.path ?? d.source,
    state,
    stateLabel: STATE_LABEL[state],
    tone: STATE_TONE[state],
    icon: STATE_ICON[state],
    percent,
    indeterminate: running && percent === null,
    downloadedText: formatBytes(d.downloaded),
    totalText: d.total ? formatBytes(d.total) : null,
    speedText: measured ? `${formatBytes(d.speed)}/с` : null,
    etaText: eta !== null ? formatDuration(eta) : null,
    connectionsText: running
      ? d.kind === "torrent"
        ? `пиров: ${d.connections}`
        : `соединений: ${d.connections}`
      : null,
    error: d.error,
    canPause: d.status === "running" || d.status === "queued",
    canResume: d.status === "paused" || d.status === "failed",
    resumeLabel: d.status === "failed" ? "Повторить" : "Продолжить",
    canOpen: d.status === "completed",
    active: d.status === "running" || d.status === "queued",
  };
}

/** "1,2 ГБ из 4 ГБ" or just the downloaded amount while the total is unknown. */
export const bytesLine = (vm: DownloadVM) =>
  vm.totalText ? `${vm.downloadedText} из ${vm.totalText}` : vm.downloadedText + " · размер неизвестен";

export interface DownloadSummary {
  total: number;
  active: number;
  running: number;
  queued: number;
  paused: number;
  failed: number;
  done: number;
  /** Sum of measured speeds of running downloads, or null when none is measured. */
  speedText: string | null;
  /** Combined progress of active downloads; null if any active total is unknown. */
  percent: number | null;
}

export function summarize(items: Download[]): DownloadSummary {
  // Each download counts once even if a backend list ever repeated an id.
  const unique = [...new Map(items.map((d) => [d.id, d])).values()];
  const by = (s: Download["status"]) => unique.filter((d) => d.status === s).length;
  const running = unique.filter((d) => d.status === "running");
  const measured = running.filter((d) => d.speed > 0 || d.downloaded > 0);
  const active = unique.filter((d) => d.status === "running" || d.status === "queued");
  const allKnown = active.length > 0 && active.every((d) => d.total);
  const sumTotal = active.reduce((n, d) => n + (d.total ?? 0), 0);
  const sumDone = active.reduce((n, d) => n + d.downloaded, 0);
  return {
    total: unique.length,
    active: active.length,
    running: running.length,
    queued: by("queued"),
    paused: by("paused"),
    failed: by("failed"),
    done: by("completed"),
    speedText: measured.length ? `${formatBytes(measured.reduce((n, d) => n + d.speed, 0))}/с` : null,
    percent: allKnown && sumTotal > 0 ? Math.min(100, (sumDone / sumTotal) * 100) : null,
  };
}

/** Ids that moved to "completed" between two observed lists. Never fires on the first list. */
export function newlyCompleted(prev: Map<number, Download["status"]> | null, next: Download[]): Download[] {
  if (!prev) return [];
  return next.filter((d) => d.status === "completed" && prev.has(d.id) && prev.get(d.id) !== "completed");
}
