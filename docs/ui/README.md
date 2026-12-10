# UI architecture

See [ADR 0001](../adr/0001-ui-v2-presentation-architecture.md) for the decision and its reasons,
[layouts.md](layouts.md) for the four layouts, [themes.md](themes.md) for the ten themes and the motion contract.

## Who owns what

```
main.tsx ─ prepareApp(): prefs → <html data-*> → load theme → render
└─ AppearanceProvider      layout/theme/density/animations; theme renderers   (appearance/)
   └─ FeaturesProvider     EventBus + navigation + feature controllers        (features/)
      ├─ NavigationProvider    section, dashboard/catalog, open panels, scroll offsets
      ├─ LibraryProvider       folders, movies, search, sort, filters, selection, drafts, commands
      ├─ DownloadsProvider     list, single shared poll, link input, commands, completion events
      └─ DownloadSettingsProvider  settings draft (loaded once), save
         └─ Workspace: MotionLayer + resolveLayout(prefs.layout).Component
            └─ layout → slots/* → presentation/* → ui/* (+ theme renderers)
```

Only `features/` and `platform/` import `@tauri-apps/*` or call `api.ts`.

## Directory map

| Path | Contents |
|---|---|
| `src/api.ts` | Typed Tauri commands (unchanged backend contract) |
| `src/platform/` | Native dialogs, safe local storage |
| `src/features/` | Controllers, pure models (`library/model.ts`, `downloads/model.ts`), event bus, navigation |
| `src/ui/` | Primitives (Button, IconButton, Input, Select, Textarea, Field, Checkbox, SegmentedControl, Menu, Dialog, Table styles, Progress, Badge, Card, Panel, Tooltip, Splitter, Empty/Loading/Error states), icon set, base CSS |
| `src/styles/tokens.css` | Semantic tokens; values are Arctic |
| `src/presentation/` | Pure view pieces; default renderers |
| `src/slots/` | Controller ↔ presentation bindings that layouts place |
| `src/layouts/` | Layout registry and layouts (`index.ts` registers them) |
| `src/themes/` | Theme registry, renderer context and themes (`index.ts` registers them) |
| `src/appearance/` | Preferences, provider, per-layout UI preferences (panel sizes etc.) |
| `src/shell/` | App root and start-up |
| `src/demo/` | In-memory mock backend for tests, `npm run demo` and screenshots |
| `public/boot.js` | Pre-render background/attributes from the last session |

## Slots

| Slot (in `slots/`) | What it shows | Feed |
|---|---|---|
| `NavigationSlot` (`sidebar` / `top` / `rail`) | Sections, active-download badge | slow |
| `LibraryHeaderSlot`, `LibraryFilterSlot`, `LibraryMessagesSlot` | Title, counts, add/rescan, search, genre/folder/availability filters, scan notices | — |
| `FolderChipsSlot`, `FolderTreeSlot` | Library folders (remove with confirmation, filter) | — |
| `LibraryTableSlot` | Sortable table, keyboard navigation, context menu | — |
| `LibraryGridSlot`, `DashboardSlot`, `RandomMovieButton`, `SortSelect` | Card grid, collections dashboard, random available movie, sort | — |
| `InspectorSlot` | Movie details editor, open/reveal | — |
| `DownloadsHeaderSlot`, `AddDownloadSlot` | Title, settings toggle, link/magnet input, .torrent picker | — |
| `DownloadListSlot`, `DownloadTableSlot`, `ActiveDownloadsSlot` | Full card list / dense table / compact unfinished rows | fast |
| `DownloadSummarySlot` | Counts, total measured speed, combined progress | slow |
| `DownloadSettingsSlot`, `DownloadSettingsPanelSlot` | Settings form / side drawer | — |
| `SettingsSlot`, `AppearanceSlot` | Settings screen: appearance + downloads | — |
| `StatusSlot` | Library size and download activity | slow |
| `MotionLayer` (shell) | Theme ambient and completion effects | events |

## Feature table

| Function | Controller intent | Backend command |
|---|---|---|
| Add / remove library folder (with confirmation) | `addFolder`, `removeFolder` | `add_library_folder`, `remove_library_folder` |
| Rescan (one at a time) | `rescan` | `rescan_library` |
| Search (debounced) | `setSearch` | `list_movies` |
| Sort, filter by folder/sub-folder/genre/availability, random pick | `toggleSort`, `setFilters`, `selectRandom` | — (client side) |
| Edit movie | `editDraft`, `saveDraft`, `resetDraft` | `update_movie` |
| Play / show in folder | `openMovie`, `revealMovie` | `open_movie`, `reveal_movie` |
| Add HTTP / magnet / .torrent | `submitLink`, `addTorrentFiles` | `add_download` |
| Pause / resume / retry / remove (confirm file delete) | `pause`, `resume`, `remove` | `pause_download`, `resume_download`, `remove_download` |
| Open / reveal downloaded file | `open`, `reveal` | `open_download`, `reveal_download` |
| Download settings | `update`, `setLimit`, `chooseDir`, `save` | `download_settings`, `set_download_settings` |
| Auto-import refresh | listener on `library-changed` | event from backend |

## Saving while the user keeps typing

Forms stay editable during a save. The editor (`LibraryProvider.saveDraft`) and the download
settings (`DownloadSettingsProvider.save`) keep three things apart:

- the **snapshot** that was sent;
- the **confirmed** state the backend returned (movie in the list, `stored` settings);
- the **current draft** the user sees.

When the response arrives, the confirmed state is updated, but the draft is only replaced where it
still equals the snapshot: a movie draft is dropped only if unchanged since the click; settings are
merged per field, and the speed-limit text is kept if it was retyped (even if invalid). So `dirty`
stays true for later input, and "Сохранено." is shown only while nothing newer is pending. On an
error the draft and the retry stay. A repeated submit during a request is ignored (one write at a
time), and a late response only touches the movie it was for. Tests: `src/test/drafts.test.tsx`
(the mock backend's `hold(cmd)` keeps a command in flight until `release()` / `fail()`).

## Removing a library folder

`removeFolder` asks for confirmation; only after the backend confirms the removal (the movies of
that folder are deleted, files on disk stay) does the controller forget them: the inspector of a
removed movie closes, drafts and editor errors of removed movies are dropped (also of movies a
search hid), and in-flight reloads and late save responses can no longer bring them back.
Cancel or an error changes nothing. A search or filter that only hides the selected movie keeps the
inspector open. Tests: `src/test/folders.test.tsx`.

## Fallbacks

| Problem | Result |
|---|---|
| Unknown theme id (stored or requested) | Arctic, message in Appearance |
| Theme stylesheet fails or takes > 4 s | Arctic, message with the reason |
| Unknown layout id | Media Station |
| Broken JSON / storage disabled | Defaults; choices work for the session |
| Theme leaves out a renderer | Shared default renderer |
| System "reduce motion" | Animations off regardless of the switch |
