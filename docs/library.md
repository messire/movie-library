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
