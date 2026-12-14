import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useAppearance } from "../appearance/AppearanceProvider";
import { useDownloadsFeed, SLOW_POLL } from "../features/downloads/DownloadsController";
import type { FeatureEvent } from "../features/events";
import { useLibrary } from "../features/library/LibraryController";
import { SECTIONS, useNavigation, type Section } from "../features/navigation";
import { useFeatureEvents } from "../features/FeaturesProvider";
import { useUpdates } from "../features/settings/UpdateController";
import { summaryLine } from "../presentation/downloads/DownloadParts";
import { NavBar } from "../presentation/shell/NavBar";
import { useRenderers } from "../themes/renderers";
import { plural } from "../format";

export function NavigationSlot({ variant, extra }: { variant: "sidebar" | "top" | "rail"; extra?: ReactNode }) {
  const nav = useNavigation();
  const d = useDownloadsFeed(SLOW_POLL);
  const { update } = useUpdates();
  const items = SECTIONS.map((s) => ({
    ...s,
    badge:
      s.id === "downloads" && d.summary.active
        ? String(d.summary.active)
        : s.id === "settings" && update
          ? "1"
          : null,
  }));
  return <NavBar variant={variant} items={items} current={nav.section} onGo={nav.go} extra={extra} />;
}

/** One-line status: library size and download activity. */
export function StatusSlot() {
  const lib = useLibrary();
  const d = useDownloadsFeed(SLOW_POLL);
  const n = lib.movies.length;
  return (
    <footer className="status-bar small" role="status" aria-live="off">
      <span>
        {n} {plural(n, "фильм", "фильма", "фильмов")} · {lib.folders.length} {plural(lib.folders.length, "папка", "папки", "папок")}
      </span>
      {lib.busy && <span>Сканирование…</span>}
      <span className="grow" />
      <span>{summaryLine(d.summary)}</span>
      {d.summary.running > 0 && <span className="mono">{d.summary.speedText ?? "скорость измеряется"}</span>}
    </footer>
  );
}

/** Which section is shown; layouts place the rendered section wherever their structure wants. */
export function SectionSwitch({ views }: { views: Record<Section, ReactNode> }) {
  const { section } = useNavigation();
  return <>{views[section]}</>;
}

function useWindowVisible() {
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

/**
 * Theme motion. The ambient background runs only while animations are on and the window is
 * visible (hidden windows, theme switches and "motion off" unmount it with its timers).
 * Completion effects follow confirmed events only; with motion off they appear without
 * animation. A theme switch drops pending effects instead of replaying them.
 */
export function MotionLayer() {
  const { motion, theme } = useAppearance();
  const { Ambient, CompletionEffect } = useRenderers();
  const visible = useWindowVisible();
  const events = useFeatureEvents();
  const [queue, setQueue] = useState<{ key: number; event: FeatureEvent }[]>([]);

  useEffect(() => {
    if (!CompletionEffect) return;
    let n = 0;
    return events.subscribe((event) => setQueue((q) => (q.length >= 3 ? q : [...q, { key: Date.now() + n++, event }])));
  }, [events, CompletionEffect]);

  useEffect(() => setQueue([]), [theme.def.id]);

  const current = queue[0];
  const done = useCallback(() => setQueue((q) => q.slice(1)), []);
  return (
    <>
      {motion && visible && Ambient && (
        <div className="ambient-layer" aria-hidden data-testid="ambient">
          <Ambient key={theme.def.id} />
        </div>
      )}
      {CompletionEffect && current && (
        <div className="effect-layer" role="status" aria-live="polite" data-testid="completion">
          <CompletionEffect key={current.key} event={current.event} onDone={done} />
        </div>
      )}
    </>
  );
}
