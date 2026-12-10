# ADR 0001 — UI v2: layouts, themes and one owner of feature state

- Status: accepted (issue #6)
- Date: 2026-12-10

## Context

UI v2 needs 4 workspace layouts and 10 themes, all freely combinable (40 combinations). Copying
pages per combination would multiply bugs and API calls; the backend (Rust/Tauri commands,
SQLite schema, `library-changed` event) must not change for the sake of appearance.

## Decision

1. **Feature controllers own all behaviour.** `features/` holds one React provider per feature
   (`LibraryProvider`, `DownloadsProvider`, `DownloadSettingsProvider`) plus `NavigationProvider`
   for shell state. They are mounted once, above the layout and the theme, and are the only code
   that imports `api.ts`, `@tauri-apps/*` or native dialogs (`platform/`). They keep everything a
   user could lose on a switch: search, sort, filters, selection, unsaved editor drafts (per movie),
   the download link being typed, the settings draft, open panels and scroll offsets.
2. **Presentation is props in, intents out.** `presentation/` components are pure (view models +
   callbacks). `slots/` bind controllers to them. Layouts and themes import slots and
   presentation, never the API. An automated test (`src/test/architecture.test.ts`) enforces this.
3. **Layout is its own setting.** A `LayoutDefinition` (`layouts/types.ts`) has a stable id,
   name, description, a schematic preview and a component that arranges semantic slots:
   navigation, toolbar, library content, inspector, downloads content, download summary/dock,
   settings, status. Layouts contain structure only: no colors, fonts or decoration.
4. **Theme is its own setting.** A `ThemeDefinition` (`themes/types.ts`) has a stable id, name,
   description, color scheme, preview swatches and a lazy `load()` returning a `ThemeModule`:
   a stylesheet scoped to `[data-theme="<id>"]` that overrides semantic tokens, and optional
   renderers for shared pieces (`Brand`, `Poster`, `DownloadProgress`, `DownloadStatus`,
   `Ambient`, `CompletionEffect`). A renderer may change how its piece looks, never the page
   structure. Anything a theme leaves out falls back to the shared default, so every theme works
   in every layout.
5. **Registries, not conditionals.** `themes/index.ts` and `layouts/index.ts` are the only
   registration points; feature and presentation code never compares theme or layout ids
   (also enforced by the architecture test). Adding a theme or layout is a new folder plus one
   line in its index.
6. **Semantic tokens.** `styles/tokens.css` defines surfaces, text, borders, accent, status,
   progress, focus, typography, spacing/density, geometry, elevation/materials, iconography and
   motion. Its values are Arctic. Components use tokens only. One icon set (`ui/icons.tsx`) for
   all themes; statuses always pair an icon and a word with the color.
7. **Appearance preferences are local** (`localStorage`, `ml.appearance.v1`), separate from
   download settings (SQLite). Defaults: theme **Arctic**, layout **Media Station**, standard
   density, animations on. Unknown ids, broken JSON, unavailable storage or a theme whose
   stylesheet fails or times out all fall back to the defaults, with a visible message for the
   failed theme. `public/boot.js` paints the last theme's background and sets the stored
   attributes before the bundle loads; `prepareApp()` loads the theme before the first render,
   so there is no flash of the wrong theme.
8. **Motion** is one contract: `data-motion="on|off"` on `<html>` (off when the user turns
   animations off or the system asks to reduce motion — the system wins). Off collapses
   motion tokens to 0 and disables CSS animations; ambient renderers are not even mounted while
   motion is off or the window is hidden. Completion effects play only for events the
   controllers actually observed (`download-completed` on a seen transition to `completed`,
   `library-imported` from `library-changed` with `added > 0`), never on first display,
   reload or a theme switch. No sounds anywhere.
9. **One poll.** Views call `useDownloadsFeed(interval)`; the downloads controller runs a single
   poll at the fastest requested interval, stops when nobody watches or the window is hidden,
   and never stacks requests.

## Consequences

- Switching layout or theme re-renders presentation only; no request, write or poll is repeated
  (tests in `src/test/app.test.tsx`).
- Themes and layouts can be developed in parallel against the same slots without a second
  presentation API.
- The Rust side and the Tauri command set are unchanged.

## Extension rules

- New layout: `layouts/<id>/index.tsx` exporting a `LayoutDefinition`; register in
  `layouts/index.ts`; use only slots and presentation; structure-only CSS next to it.
- New theme: `themes/<id>/index.ts` with the definition and `load: () => import("./theme")`,
  where `theme.ts` imports its stylesheet (all rules under `[data-theme="<id>"]`) and exports
  optional renderers; register in `themes/index.ts`. Local, licensed fonts and assets only,
  with Latin and Cyrillic.
- New feature behaviour goes into a controller, then a slot; never into a layout or theme.
