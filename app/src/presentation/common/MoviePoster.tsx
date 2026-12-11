// A movie's picture: the frame or image the library has for it, or the theme's placeholder
// while there is none (or when the image cannot be loaded).
import { useState } from "react";
import type { Movie } from "../../api";
import { useRenderers } from "../../themes/renderers";

export function MoviePoster({ movie }: { movie: Movie }) {
  const { Poster } = useRenderers();
  const [failed, setFailed] = useState<string | null>(null);
  const src = movie.posterUrl ?? null;
  if (!src || failed === src) return <Poster movie={movie} />;
  return (
    <div className="poster poster--image" data-missing={movie.missing || undefined} data-kind={movie.poster?.kind} aria-hidden>
      <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} />
    </div>
  );
}
