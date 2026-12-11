# Library

How the library finds, stores and shows movies. UI structure is in [ui/README.md](ui/README.md).

## Movie pictures (#23)

Every movie card shows a picture: a **frame from the film** or the user's **own image**. Until a
movie has one, the theme's placeholder (initials) is shown.

- **Frames.** A background worker (`ml_library::Pictures`) takes one frame for every movie that
  has no picture, newest movies first, one at a time with a short pause between files. The frame
  is taken at a random point between 30 % and 70 % of the film's length, away from opening titles
  and credits, scaled to 640 px wide and saved as JPEG. A file ffmpeg cannot read is marked as
  failed and not retried on its own ("Другой кадр" or "Убрать" tries again).
- **ffmpeg** is not shipped with the app. It is looked up at the path from *Настройки → Картинки
  фильмов* (the program or its folder), then on `PATH`, then in winget's link folder
  (`%LOCALAPPDATA%\Microsoft\WinGet\Links`, for an app started before ffmpeg was installed).
  Without it no frames are taken; the settings say so and suggest `winget install ffmpeg`.
  On Windows ffmpeg runs without a console window; a run is stopped after 60 s.
- **Inspector actions:** *Другой кадр* (a new random frame now), *Своя картинка…* (JPEG, PNG,
  WebP, GIF or BMP up to 25 MB, checked by content, copied into the app), *Убрать* (back to the
  placeholder; with automatic frames on, a new frame follows).
- **Storage.** Pictures are files in `<app data>/pictures/<movie id>.img`; the movie row records
  the kind (`frame`/`custom`) and a version (schema migration 3). Video files are never changed.
  A picture survives rescans and restarts. Removing a library folder removes its pictures;
  orphaned and half-written files are cleaned up at start.
- **Loading in the UI.** The webview reads pictures through the app's own `poster:` protocol
  (`http://poster.localhost/<id>?v=<version>` on Windows), which serves only picture files by
  movie id. The version in the URL changes with every new picture, so caches never show an old
  one. New frames arrive as `movie-changed` events and only replace the picture fields, so an
  unsaved edit in the inspector is kept.
- **Mock backend** (tests, demo, e2e): generated abstract SVG "frames", no real images.

## Cards (#24)

Frames are landscape, so cards are too: the picture area is 16:9 (`.poster`), with the title,
year, rating and genres below it. A custom image fills the same area (`object-fit: cover`), and
theme placeholders are drawn for the 16:9 box. The size slider sets the minimum card width from
160 to 360 px (defaults: Media Station and Noir 220, Cinema 260); a width saved by an older version
is raised to the new minimum. Only in a very short list (≤ 400 px, the minimum window with the downloads open) does the
picture shrink to a 4:1 strip (see
[ui/layouts.md](ui/layouts.md#small-windows-16-17)). The inspector shows the picture full width
(up to 360 px) in card layouts and at 180 px next to the table.

## Grouping (#25)

*Группировка* in the filter bar of every layout: *Без группировки*, *По годам* (newest first,
*Год не указан* last) or *По жанрам* (alphabetical, case-insensitive; a movie with several genres
is in each of its groups; *Без жанра* last). Groups have a header with the count that collapses
the group, in the card grid and in the table (one `<tbody>` per group, arrow keys move across
groups). Sorting applies inside each group; search and filters apply first. The choice is kept
between runs (`library.groupBy`); collapsed groups reset when the grouping changes.

## Browsing by folder (#26)

*Группировка → По папкам* shows the library as its folder tree: the current folder's sub-folders
first (as cards or table rows with a folder mark, the number of videos in the branch and a
picture of one of them), then the movies right in that folder. Opening a folder (click, Enter,
double-click or *Открыть папку* in the menu) goes down a level; the path above the list
(*Все папки* › `D:\Video` › `Курсы` …) goes back to any level. With a single library folder the
top level is that folder; with several, they are the top level. The folder chips and the folder
tree (Archive) set the same location. A search or a genre/availability filter lists all matches
of the current branch flat, without folders. The view is built in the UI from the movie paths
(`features/library/entries.ts`); folders are list entries with negative ids, never selected.

## Series as one card (#27)

With *Сериалы одной карточкой* on (default), episodes are collapsed into one card:

- **Episodes** are recognised by `S01E02`, `1x02`, `E02`/`Ep 2`/`Episode 2`, `Серия 2`, or a
  leading number (`01 Intro`, `001 Conclusion`). Leading numbers count only with three or more
  such files in a folder (or two zero-padded ones), starting at 0–2, without big gaps, so movies
  like `12 Angry Men` and `2 Fast 2 Furious` in one folder stay separate.
- **A series** is two or more episodes in one folder with the same name before the episode
  mark; season folders (`Season 2`, `Сезон 1`, `S03`, `2 сезон`) join their parent folder. Its
  title is that name, or the folder name for numbered lessons.
- **The card** shows the number of episodes and seasons, the total size and the picture of the
  first episode that has one. The inspector lists the episodes by season (each can be played),
  *Смотреть с первой серии* plays the first episode on disk, and the title, year, rating, genres
  and comment of the series are saved by series key (`series` table, migration 4), so they
  survive rescans. Episodes keep their own details.
- Search finds a series by its episodes (the card shows the matching episodes).
