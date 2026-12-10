# Third-party components

The app is built on open-source libraries; all are pulled from crates.io and npm under their own
licenses (`Cargo.lock` and `app/package-lock.json` list exact versions). Notable ones:

| Component | License | Used for |
|---|---|---|
| [Tauri](https://tauri.app) | MIT / Apache-2.0 | desktop shell |
| [librqbit](https://github.com/ikatson/rqbit) | Apache-2.0 | BitTorrent protocol (peers, DHT, trackers), behind `crates/ml-torrent` |
| [reqwest](https://github.com/seanmonstar/reqwest) | MIT / Apache-2.0 | HTTP client of the download engine |
| [rusqlite](https://github.com/rusqlite/rusqlite) (bundles SQLite, public domain) | MIT | storage |
| [React](https://react.dev) | MIT | UI |
