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
app/                React UI
  src-tauri/        Tauri shell: commands, events, window
```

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
```

## Release build

```bash
cd app
npm run tauri build    # installers in target/release/bundle/
```

Note: the torrent library needs IPv6 sockets from the OS (present on Windows, macOS and normal
Linux). Where they are missing, the app still runs and torrent downloads report that the client
did not start; the torrent tests skip themselves there.

Third-party components: [THIRD_PARTY.md](THIRD_PARTY.md).
