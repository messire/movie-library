// Base for completion effects: shows a themed mark for a confirmed event, then reports done.
// With motion off the same mark appears without animation (CSS animations are disabled).
import { useEffect, type ReactNode } from "react";
import type { FeatureEvent } from "../../features/events";

export const EFFECT_MS = 2400;

export function eventText(e: FeatureEvent): string {
  return e.type === "download-completed" ? e.name : `в библиотеку добавлено: ${e.added}`;
}

export function CompletionFrame({
  event,
  onDone,
  className,
  children,
}: {
  event: FeatureEvent;
  onDone: () => void;
  className: string;
  children: ReactNode;
}) {
  useEffect(() => {
    const t = setTimeout(onDone, EFFECT_MS);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div className={`fx-completion ${className}`} data-event={event.type}>
      {children}
    </div>
  );
}
