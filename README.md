# Movie Library

Desktop app for a personal movie library, with a built-in download and torrent client.
Windows first; Linux and macOS should work as well.

Stack: Rust, [Tauri 2](https://tauri.app), React + TypeScript + Vite, SQLite.

## Layout

```
Cargo.toml          Rust workspace
crates/
  ml-library/       library: video file model, folder scanner, metadata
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

## Requirements

| Tool | Version |
|---|---|
| Rust | stable, 1.88 or newer |
| Node.js | 22 or newer |
| Windows | Visual Studio 2022 Build Tools with "Desktop development with C++"; WebView2 (preinstalled on Windows 10/11) |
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
npm run e2e --prefix app         # browser smoke over 4 layouts × 10 themes (Chromium + mock backend;
                                 # once: npx --prefix app playwright install chromium)
```

Integration results, screenshots and known limitations: [docs/ui/integration-report.md](docs/ui/integration-report.md).

UI without the desktop shell: `npm run demo --prefix app` serves the interface in a browser on
an in-memory **mock** backend (sample library and downloads; nothing touches the disk).

## Release build

```bash
cd app
npm run tauri build    # installers in target/release/bundle/
```

Note: the torrent library needs IPv6 sockets from the OS (present on Windows, macOS and normal
Linux). Where they are missing, the app still runs and torrent downloads report that the client
did not start; the torrent tests skip themselves there.

Third-party components: [THIRD_PARTY.md](THIRD_PARTY.md).
