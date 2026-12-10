# #16 — Media Station at 800×500: before / after

Chromium, `npm run e2e -- --only=ms-min` (mock backend, Vite dev server), inspector + filters +
expanded dock (190 px stored height).

| | Before (master `d2a04be`, old CSS) | After |
|---|---|---|
| Checks passed | 2 / 43 | 43 / 43 |
| Arctic compact table: list area | 410×4 px, 0 whole rows | 411×177 px, header + 5 rows |
| Arctic standard grid: list area | 399×0 px, 0 cards | 399×142 px, 2 whole cards |

Screenshots: `before-min-compact-table-arctic.jpg` (from the #9 matrix), `after-*.jpg`; per theme
in `../matrix/sizes/media-station-min-*`.
