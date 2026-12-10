import { useEffect, useState, type ReactNode } from "react";
import { useAppearance } from "../appearance/AppearanceProvider";
import { useDownloadsFeed, SLOW_POLL } from "../features/downloads/DownloadsController";
import type { FeatureEvent } from "../features/events";
import { useLibrary } from "../features/library/LibraryController";
import { SECTIONS, useNavigation, type Section } from "../features/navigation";
import { useFeatureEvents } from "../features/FeaturesProvider";
import { summaryLine } from "../presentation/downloads/DownloadParts";
import { NavBar } from "../presentation/shell/NavBar";
import { useRenderers } from "../themes/renderers";
import { plural } from "../format";

export function NavigationSlot({ variant, extra }: { variant: "sidebar" | "top" | "rail"; extra?: ReactNode }) {
  const nav = useNavigation();
  const d = useDownloadsFeed(SLOW_POLL);
  const items = SECTIONS.map((s) => ({
    ...s,
    badge: s.id === "downloads" && d.summary.active ? String(d.summary.active) : null,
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
 * Theme motion: the ambient background (only while animations are on and the window is
 * visible, so hidden windows and theme switches unmount it and its timers) and completion
 * effects for confirmed events only.
 */
export function MotionLayer() {
  const { motion, theme } = useAppearance();
  const { Ambient, CompletionEffect } = useRenderers();
  const visible = useWindowVisible();
  const events = useFeatureEvents();
  const [queue, setQueue] = useState<FeatureEvent[]>([]);

  useEffect(() => {
    if (!motion || !CompletionEffect) return;
    return events.subscribe((e) => setQueue((q) => (q.length > 3 ? q : [...q, e])));
  }, [events, motion, CompletionEffect]);

  // A theme switch or turning motion off drops pending effects instead of replaying them.
  useEffect(() => setQueue([]), [theme.def.id, motion]);

  const current = queue[0];
  return (
    <>
      {motion && visible && Ambient && (
        <div className="ambient-layer" aria-hidden>
          <Ambient key={theme.def.id} />
        </div>
      )}
      {motion && CompletionEffect && current && (
        <div className="effect-layer" aria-hidden>
          <CompletionEffect key={`${current.type}:${"id" in current ? current.id : current.added}:${queue.length}`} event={current} onDone={() => setQueue((q) => q.slice(1))} />
        </div>
      )}
    </>
  );
}
