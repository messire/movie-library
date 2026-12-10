import type { ComponentType } from "react";
import type { Movie } from "../api";
import type { DownloadVM } from "../features/downloads/model";
import type { FeatureEvent } from "../features/events";
import type { ProgressProps } from "../ui/primitives";

/**
 * Presentation pieces a theme may replace. Each has a shared default; a theme overrides only
 * what its art direction needs. Renderers draw inside the slot they are given and never decide
 * the page structure (that belongs to the layout).
 */
export interface Renderers {
  /** App mark in the navigation. */
  Brand: ComponentType<{ compact?: boolean }>;
  /** Poster area of a movie card; there are no real posters yet, so an original placeholder. */
  Poster: ComponentType<{ movie: Movie }>;
  /** Progress of a download or of a combined summary. */
  DownloadProgress: ComponentType<ProgressProps & { state?: DownloadVM["state"] }>;
  /** Status of a download: always icon + word, never color alone. */
  DownloadStatus: ComponentType<{ vm: DownloadVM }>;
  /** Decorative background. Mounted only while animations are on and the window is visible. */
  Ambient: ComponentType | null;
  /** One-shot effect for a confirmed completion or import; must call onDone when finished. */
  CompletionEffect: ComponentType<{ event: FeatureEvent; onDone: () => void }> | null;
}

export interface ThemeModule {
  /** Optional overrides of shared renderers. */
  renderers?: Partial<Renderers>;
}

export interface ThemeDefinition {
  /** Stable id: stored in preferences and set as `data-theme` on <html>. */
  id: string;
  name: string;
  description: string;
  colorScheme: "light" | "dark";
  /** Colors for the picker preview and for the pre-render background (no flash on start). */
  swatches: { bg: string; surface: string; accent: string; text: string; muted: string };
  /** Loads the stylesheet (scoped to `[data-theme="<id>"]`), fonts and renderers. Lazy. */
  load: () => Promise<ThemeModule>;
}
