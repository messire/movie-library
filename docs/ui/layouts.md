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

## Small windows (#16, #17)

At the 800×500 minimum, with the inspector, folder tree, filters and (Media Station) the dock all
open, every layout keeps the movie list usable: its column header and at least two whole rows (or
two whole cards), and it scrolls; nothing has to be collapsed by hand. Structure only, no theme
involvement (`layouts.css`, `media-station.css`):

- Media Station: the content area claims `min(340px, 100% − 150px)` of the height, so the dock
  gives way (its body scrolls) instead of squeezing the list; the stored dock height is kept and
  comes back as soon as the window has room (e.g. 190 px at 1280×800).
- All layouts (`.lib-section`): the main column keeps at least 320 px; the inspector (min 260 px,
  at most half of the section) and the folder tree (min 150 px) give way first. Stored widths are
  not changed.
- When the library column is ≤ 540 px tall (container query `lib-main`): folder chips form one row
  that scrolls sideways, the header keeps title and actions on one row, and cards drop the genre
  line; only when it is ≤ 400 px tall (the 800×500 minimum with the dock open) does the picture
  shrink to a low 4:1 strip, so film frames keep 16:9 otherwise; when it is ≤ 540 px tall and
  ≤ 620 px wide, the search takes one row
  and the selects share the next, and header buttons show icons only (names and tooltips stay).

Browser checks: the matrix measures the list in every layout × theme at every size, and
`npm run e2e -- --only=ms-min` covers Media Station in detail (10 themes × compact/standard ×
table/grid, 600-movie and empty catalogues, keyboard, dock collapse/expand, window resize). They
measure the part of the list that is really on screen (window ∩ clipping ancestors), hit-test
rows/cards for overlap, check the sticky header and that the list scrolls. Before/after for #16:
`docs/ui/issue-16/`.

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
