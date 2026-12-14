# Movie Library

Desktop app for a personal movie library, with a built-in download and torrent client.
Windows first; Linux and macOS should work as well.

Stack: Rust, [Tauri 2](https://tauri.app), React + TypeScript + Vite, SQLite.

## Layout

```
Cargo.toml          Rust workspace
crates/
  ml-library/       library: video file model, folder scanner, metadata, movie pictures
  ml-db/            SQLite storage and migrations
  ml-download/      HTTP download engine: multi-connection with work stealing, resumable
  ml-torrent/       torrent client (magnet links, .torrent files) on top of librqbit
  ml-manager/       download queue, persisted state, finished files -> library
app/                React UI (layouts × themes over shared feature controllers)
  src-tauri/        Tauri shell: commands, events, window
docs/
  adr/              architecture decisions
  ui/               UI architecture: state ownership, slots, extension rules
```

## UI

The interface is one app with interchangeable **layouts** (how the workspace is arranged) and
**themes** (how it looks), chosen in *Настройки → Оформление*. Both are registered modules over
the same feature controllers, so switching never loses unsaved input or restarts downloads.
Layouts: Media Station (default), Cinema, Archive, Noir (Dashboard) — see
[docs/ui/layouts.md](docs/ui/layouts.md). Themes: Arctic (default), Midnight Cinema, Noir, Cyberpunk,
Synthwave, Retro VHS, RPG, Ronin, Corsair, Solarpunk — see [docs/ui/themes.md](docs/ui/themes.md)
(screenshots in `docs/ui/themes/`). Animations can be turned off; the system reduced-motion setting
always wins. Defaults: layout Media Station, theme Arctic. Details: [docs/ui/README.md](docs/ui/README.md),
[ADR 0001](docs/adr/0001-ui-v2-presentation-architecture.md).

## Library

Folders of video files are scanned into a SQLite library; titles and years are guessed from file
names and can be edited. Cards show a frame from the film (taken with ffmpeg) or the user's own
image. Details: [docs/library.md](docs/library.md).

## Requirements

| Tool | Version |
|---|---|
| Rust | stable, 1.88 or newer |
| Node.js | 22 or newer |
| Windows | Visual Studio 2022 Build Tools with "Desktop development with C++"; WebView2 (preinstalled on Windows 10/11) |
| ffmpeg (optional) | any recent build on `PATH` or set in the settings; used for frames on movie cards ([docs/library.md](docs/library.md)) |
| Linux | `libwebkit2gtk-4.1-dev librsvg2-dev libayatana-appindicator3-dev libxdo-dev build-essential` |

## Development

```bash
cd app
npm install
npm run tauri dev      # app with hot reload
```

## Checks

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all -- --check
npm run typecheck --prefix app
npm test --prefix app            # frontend unit, contract and integration tests (mock backend)
npm run build --prefix app
npm run e2e --prefix app         # browser matrix: 4 layouts × 10 themes × 4 window sizes/densities on the
                                 # production demo bundle (Chromium + MOCK backend): real reachability
                                 # of actions, contrast measured on rendered pixels, screenshots
                                 # (once: npx --prefix app playwright install chromium)
```

Native end-to-end check of the real app (Windows; UI → Tauri → Rust → disk/loopback network,
isolated temp data, local HTTP/tracker/seeder fixtures):

```bash
cargo build --release -p ml-torrent --example native_fixtures
cd app && npx tauri build && node e2e/native.cjs   # system dialogs answered via UI Automation (native-dialog.ps1)
```

`MOVIE_LIBRARY_DATA_DIR=<folder>` makes the app keep its database and torrent state in that folder
instead of the user's app-data folder (used by the native check; also works for a portable setup).

CI (`.github/workflows/ci.yml`) runs the frontend and Rust checks on Linux and the full workspace
build/tests on Windows for every pull request.

Integration results, screenshots and known limitations: [docs/ui/integration-report.md](docs/ui/integration-report.md).

UI without the desktop shell: `npm run demo --prefix app` serves the interface in a browser on
an in-memory **mock** backend (sample library and downloads; nothing touches the disk).

## Release

Installers for Windows (NSIS `.exe` and `.msi`) are published on the
[Releases](https://github.com/messire/movie-library/releases) page. They are not code-signed, so
Windows SmartScreen asks for confirmation on first start ("More info" → "Run anyway").

To publish a release: set the same version in `app/src-tauri/tauri.conf.json`, `Cargo.toml`
(workspace) and `app/package.json`, update `docs/release-notes.md`, then push a tag `vX.Y.Z`.
`.github/workflows/release.yml` builds on Windows, runs the tests, and attaches the installers and
`SHA256SUMS.txt` to the GitHub release. A tag `vX.Y.Z-preview.N` publishes a pre-release for the
Preview update channel. The app updates itself (Stable or Preview channel, rollback to stable):
see [docs/updates.md](docs/updates.md), including the one-time signing key setup.

Local build:

```bash
cd app
npm run tauri build    # installers in target/release/bundle/
```

Note: the torrent library needs IPv6 sockets from the OS (present on Windows, macOS and normal
Linux). Where they are missing, the app still runs and torrent downloads report that the client
did not start; the torrent tests skip themselves there.

Third-party components: [THIRD_PARTY.md](THIRD_PARTY.md).
