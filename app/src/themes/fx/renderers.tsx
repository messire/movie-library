// Building blocks for theme renderers. Each theme combines them with its own stylesheet; the
// markup stays honest: placeholders show only real fields (title, year, id), never fake art.
import type { Movie } from "../../api";
import type { FeatureEvent } from "../../features/events";
import { initials } from "../../presentation/common/defaultRenderers";
import { Icon, type IconName } from "../../ui/icons";
import { CompletionFrame, eventText } from "./Completion";

export function makeBrand(tagline: string, icon: IconName = "film") {
  return function ThemedBrand({ compact }: { compact?: boolean }) {
    return (
      <div className="brand" aria-label="Movie Library">
        <span className="brand__mark" aria-hidden>
          <Icon name={icon} />
        </span>
        {!compact && (
          <span className="brand__text">
            <span className="brand__name">Movie Library</span>
            <span className="brand__tagline">{tagline}</span>
          </span>
        )}
      </div>
    );
  };
}

/**
 * A themed poster placeholder. `caption` may only use real data (e.g. the record id or year);
 * decorations are empty elements styled by the theme.
 */
export function makePoster(variant: string, caption?: (m: Movie) => string | null, decorations = 2) {
  return function ThemedPoster({ movie }: { movie: Movie }) {
    const c = caption?.(movie) ?? null;
    return (
      <div className={`poster poster--${variant}`} data-missing={movie.missing || undefined} aria-hidden>
        {Array.from({ length: decorations }, (_, i) => (
          <span key={i} className={`poster__deco poster__deco--${i + 1}`} />
        ))}
        <span className="poster__initials">{initials(movie.title)}</span>
        {movie.year && <span className="poster__year">{movie.year}</span>}
        {c && <span className="poster__caption">{c}</span>}
      </div>
    );
  };
}

export function makeCompletion(variant: string, titles: { download: string; import: string }, mark?: string) {
  return function ThemedCompletion({ event, onDone }: { event: FeatureEvent; onDone: () => void }) {
    return (
      <CompletionFrame event={event} onDone={onDone} className={`fx-completion--${variant}`}>
        {mark && (
          <span className="fx-completion__mark" aria-hidden>
            {mark}
          </span>
        )}
        <span className="fx-completion__body">
          <span className="fx-completion__title">{event.type === "download-completed" ? titles.download : titles.import}</span>
          <span className="fx-completion__text">{eventText(event)}</span>
        </span>
      </CompletionFrame>
    );
  };
}
