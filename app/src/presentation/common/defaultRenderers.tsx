// Shared renderers: what every theme uses unless it registers its own.
import type { Movie } from "../../api";
import type { DownloadVM } from "../../features/downloads/model";
import { Icon } from "../../ui/icons";
import { Badge, Progress, type ProgressProps } from "../../ui/primitives";
import type { Renderers } from "../../themes/types";

export function DefaultBrand({ compact }: { compact?: boolean }) {
  return (
    <div className="brand" aria-label="Movie Library">
      <span className="brand__mark" aria-hidden>
        <Icon name="film" />
      </span>
      {!compact && <span className="brand__name">Movie Library</span>}
    </div>
  );
}

/** First letters of the title: a neutral, honest stand-in until real posters exist. */
export function initials(title: string) {
  const words = title.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

export function DefaultPoster({ movie }: { movie: Movie }) {
  return (
    <div className="poster" data-missing={movie.missing || undefined} aria-hidden>
      <span className="poster__initials">{initials(movie.title)}</span>
      {movie.year && <span className="poster__year">{movie.year}</span>}
    </div>
  );
}

const TONE: Record<DownloadVM["state"], ProgressProps["tone"]> = {
  queued: "neutral",
  metadata: "accent",
  running: "accent",
  paused: "neutral",
  failed: "danger",
  completed: "success",
  seeding: "success",
};

export function DefaultDownloadProgress({ state, ...p }: ProgressProps & { state?: DownloadVM["state"] }) {
  return <Progress tone={state ? TONE[state] : p.tone} {...p} />;
}

export function DefaultDownloadStatus({ vm }: { vm: DownloadVM }) {
  return (
    <Badge tone={vm.tone} icon={vm.icon}>
      {vm.stateLabel}
    </Badge>
  );
}

export const DEFAULT_RENDERERS: Renderers = {
  Brand: DefaultBrand,
  Poster: DefaultPoster,
  DownloadProgress: DefaultDownloadProgress,
  DownloadStatus: DefaultDownloadStatus,
  Ambient: null,
  CompletionEffect: null,
};
