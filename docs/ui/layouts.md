# Layouts

Four workspace layouts over the same slots (see [README](README.md)). Chosen in
*Настройки → Оформление → Компоновка*; stored locally; independent of the theme.

| ID | Name | Library | Downloads and navigation |
|---|---|---|---|
| `media-station` | Media Station (default, fallback) | Top navigation; table **or** cards (toggle), card size, folder chips, filters, inspector with resizable width | Bottom dock: live summary, add form and unfinished downloads with actions; collapsible, resizable height (16 px steps with arrows, Home/End); "Все загрузки" opens the full screen |
| `cinema` | Cinema | Grid of compact vertical cards (placeholder poster slot, title, year, genres, rating, availability), card size, sort, filters, inspector with poster | Labelled side navigation with an activity card (stacked summary); full downloads screen with cards |
| `archive` | Archive | Folder tree (library folders and their sub-folders from movie paths, resizable), dense sortable table with column picker, inspector | Labelled side navigation; dense technical downloads table (type, status, progress, bytes, size, speed, ETA, peers/connections, actions pinned right); status bar |
| `showcase` | Noir (Dashboard) | Home: collections from existing data (recently added, rated 7+, top genres), random available movie, search, active downloads summary; full catalog (grid, sort, filters, folders) | Icon rail with tooltips (labels stay accessible names); full downloads screen |

The `showcase` id keeps the Noir (Dashboard) layout apart from the Noir theme.

## Media Station in a small window (#16)

At the 800×500 minimum, with the inspector, filters and the dock all open, the movie list keeps
its column header and at least two whole rows (or two whole cards) and scrolls; nothing has to be
collapsed by hand. Structure only, no theme involvement:

- the content area claims `min(340px, 100% − 150px)` of the height, so the dock gives way (its body
  scrolls) instead of squeezing the list; the stored dock height is kept and comes back as soon as
  the window has room (e.g. 190 px at 1280×800);
- the inspector never takes more than half the width;
- when the library column is ≤ 440 px tall (container query on `.ms-main`): folder chips form one
  row that scrolls sideways, the header keeps title and actions on one row, and cards show a low
  poster strip without the genre line; when it is also ≤ 620 px wide, the search takes one row and
  the selects share the next, and header buttons show icons only (names and tooltips stay).

Browser regression: `npm run e2e -- --only=ms-min` (10 themes × compact/standard × table/grid,
600-movie and empty catalogues, keyboard, dock collapse/expand, window resize). It measures the
part of the list that is really on screen (window ∩ clipping ancestors), hit-tests rows/cards for
overlap, checks the sticky header and that the list scrolls. Before/after: `docs/ui/issue-16/`.

## Shared behaviour

- Every layout exposes the same operations: add/remove folders (with the system confirmation),
  rescan, search, sort/filter, select, edit all fields, open/reveal, add HTTP/magnet/.torrent,
  pause/resume/retry, remove (asks whether to delete a finished file), open/reveal downloads,
  download settings, errors, auto-import. They call the same controller intents (tested).
- Switching layout keeps the section, search, sort, filters, selection, editor and settings
  drafts, the download link, open panels and scroll positions, and repeats no request.
- Unknown values are shown as unknown ("размер неизвестен", "скорость измеряется"), never as
  zero. Collections are built only from title, year, rating, genres and added time; there
  are no posters, favourites or watch state in the data, so none are shown. Cards keep a
  poster slot (`Poster` renderer) for when real posters exist.
- Panel sizes, the dock state, card size, table/cards view and columns are stored per layout
  (`ml.layout-ui.v1`). Splitters work with the mouse and with the keyboard.
- Lists: ↑/↓ (table) or arrows (cards) move the selection, Enter plays, Shift+F10 or the
  context-menu key opens the actions menu; all actions are also visible buttons.
- Windows narrower than 1000 px fold the labelled sidebar into icons.
