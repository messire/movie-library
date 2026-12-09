import { useState } from "react";
import { LibraryView } from "./views/LibraryView";
import { DownloadsView } from "./views/DownloadsView";

type Section = "library" | "downloads";

const SECTIONS: { id: Section; title: string }[] = [
  { id: "library", title: "Библиотека" },
  { id: "downloads", title: "Загрузки" },
];

export function App() {
  const [section, setSection] = useState<Section>("library");

  // Both views stay mounted, so switching sections keeps their state (search, selection,
  // scroll position); only the active one is shown.
  return (
    <div className="layout">
      <nav className="sidebar">
        <div className="brand">Movie Library</div>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            className={s.id === section ? "nav-item active" : "nav-item"}
            onClick={() => setSection(s.id)}
          >
            {s.title}
          </button>
        ))}
      </nav>
      <main className="content" hidden={section !== "library"}>
        <LibraryView active={section === "library"} />
      </main>
      <main className="content" hidden={section !== "downloads"}>
        <DownloadsView active={section === "downloads"} />
      </main>
    </div>
  );
}
