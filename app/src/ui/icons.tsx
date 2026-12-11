// One icon set for the whole app: simple original stroke glyphs on a 24×24 grid. Themes restyle
// them through tokens (--icon-size, --icon-stroke, currentColor) and never ship their own set.

const PATHS = {
  library: "M4 4h4v16H4zM10 4h4v16h-4zM16.5 4.5l3.8 1-3.9 14.6-3.8-1",
  downloads: "M12 3v12M7 10l5 5 5-5M4 19h16",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7 7 0 0 1-2.2 1.3L14.6 21h-4l-.4-2.3a7 7 0 0 1-2.2-1.3l-1.9.7-2-3.4 1.6-1.2a7 7 0 0 1 0-2.6L4 9.7l2-3.4 1.9.7a7 7 0 0 1 2.2-1.3L10.6 3h4l.4 2.3a7 7 0 0 1 2.2 1.3l1.9-.7 2 3.4-1.6 1.2a7 7 0 0 1 0 2.6z",
  home: "M4 11l8-7 8 7M6 9.5V20h4v-6h4v6h4V9.5",
  folderPlus: "M3 6h6l2 2h10v11H3zM12 11v6M9 14h6",
  folder: "M3 6h6l2 2h10v11H3z",
  refresh: "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4.5 4.5",
  play: "M7 4.5v15l12-7.5z",
  reveal: "M3 6h6l2 2h10v11H3zM10 13h7M14 10l3 3-3 3",
  pause: "M8 5v14M16 5v14",
  resume: "M7 4.5v15l12-7.5z",
  retry: "M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  close: "M6 6l12 12M18 6L6 18",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  table: "M3 5h18v14H3zM3 10h18M3 15h18M9 5v14",
  chevronDown: "M6 9l6 6 6-6",
  chevronRight: "M9 6l6 6-6 6",
  chevronUp: "M6 15l6-6 6 6",
  sortAsc: "M7 18V6M4 9l3-3 3 3M13 7h7M13 12h5M13 17h3",
  sortDesc: "M7 6v12M4 15l3 3 3-3M13 7h3M13 12h5M13 17h7",
  shuffle: "M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3",
  magnet: "M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  check: "M5 12.5l4.5 4.5L19 7",
  alert: "M12 3l9.5 17h-19zM12 10v4M12 17.5h.01",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  seed: "M12 20V10M12 10c0-4 3-6 7-6 0 4-3 6-7 6zM12 13c0-3-2.5-5-6-5 0 3.5 2.5 5 6 5z",
  film: "M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4",
  star: "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z",
  missing: "M6 3h8l4 4v14H6zM14 3v4h4M9 12l6 6M15 12l-6 6",
  queue: "M4 6h16M4 12h10M4 18h6M17 15v6M14 18h6",
  speed: "M12 14l4-6M4.9 18a9 9 0 1 1 14.2 0",
  palette:
    "M12 3a9 9 0 0 0 0 18c1.1 0 1.5-.8 1.5-1.6 0-1.2-1-1.5-1-2.6 0-.9.7-1.3 1.6-1.3H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3zM7.5 12h.01M9.5 7.5h.01M14.5 7.5h.01",
  layout: "M3 4h18v16H3zM3 9h18M9 9v11",
  dock: "M3 4h18v16H3zM3 15h18",
  sidebar: "M3 4h18v16H3zM9 4v16",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5h.01",
  plus: "M12 5v14M5 12h14",
  sparkle: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z",
  image: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01",
} as const;

export type IconName = keyof typeof PATHS;

export const ICON_NAMES = Object.keys(PATHS) as IconName[];

export function Icon({ name, label, className }: { name: IconName; label?: string; className?: string }) {
  return (
    <svg
      className={className ? `ui-icon ${className}` : "ui-icon"}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
