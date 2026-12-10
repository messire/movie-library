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

### Fonts

Theme fonts are bundled from [Fontsource](https://fontsource.org) packages (`@fontsource/*`,
latin + cyrillic subsets only, no network access at runtime). All are licensed under the
[SIL Open Font License 1.1](https://openfontlicense.org):

| Font | Theme |
|---|---|
| Oswald, PT Sans | Midnight Cinema (PT Sans also Ronin) |
| Playfair Display, PT Serif, PT Mono | Noir |
| Russo One, Exo 2, JetBrains Mono | Cyberpunk |
| Unbounded, Montserrat | Synthwave |
| Press Start 2P, IBM Plex Mono | Retro VHS |
| Cormorant Garamond, Philosopher | RPG |
| Noto Serif | Ronin |
| Kurale, Alice | Corsair |
| Comfortaa, Nunito | Solarpunk |

Arctic uses the system UI font.
