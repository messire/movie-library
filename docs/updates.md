# Updates and release channels

The app updates itself from [GitHub Releases](https://github.com/messire/movie-library/releases)
on one of two channels, chosen in *Настройки → Обновления*:

| Channel | Gets | Manifest |
|---|---|---|
| **Stable** (default) | regular releases `vX.Y.Z` | `releases/latest/download/latest.json` (GitHub's "latest" release never is a pre-release) |
| **Preview** | pre-releases `vX.Y.Z-preview.N`, and regular releases when they are newer | `releases/download/preview-channel/latest.json` (a fixed pre-release that only holds the manifest) |

## What is offered

`ml_update::offer` (crates/ml-update) decides, for the selected channel:

- a **newer version** is always offered (`1.1.0` is newer than `1.1.0-preview.3`);
- **back to stable**: a preview build on the Stable channel is offered the current stable
  release even though its number is lower. This happens only after switching Preview → Stable:
  once a stable build is installed, nothing older is ever offered. The UI asks for confirmation;
- nothing else (the same version, an older preview, an older release).

Switching the channel saves it and checks the new channel at once. The app also checks once
at startup (5 s after start) unless *Проверять обновления при запуске* is off; a found update
puts a mark on *Настройки* in the navigation.

## Installing

*Установить* (or *Вернуться на X*):

1. saves a copy of the database to `<app data>/backups/library-<from>-to-<to>-<time>.db`
   (`VACUUM INTO`; the 5 newest copies are kept);
2. downloads the installer of the same type the app was installed with (NSIS or MSI), checks
   its signature, and that the signed version is the announced one (`requireSignedVersion`);
3. runs it in passive mode: the app closes, the installer replaces it (downgrades are allowed,
   `bundle.windows.allowDowngrades`), and the new version starts. The library, settings and
   downloads stay: they live in the app data folder, not in the install folder.

### Database and rollback

Migrations only add (`PRAGMA user_version` counts them) and an older build ignores migrations it
does not know, so a stable build keeps working on a database a preview build has upgraded. **Keep
preview migrations additive** (new tables or columns with defaults; never rename, drop or change
the meaning of existing data). If a rollback ever needs the old data, the copy from step 1 is in
the backups folder.

## Publishing

Set the version in `app/src-tauri/tauri.conf.json`, `Cargo.toml` (workspace) and
`app/package.json`, update `docs/release-notes.md`, and push the tag:

- `vX.Y.Z` — Stable. Published as a regular release ("latest").
- `vX.Y.Z-preview.N` — Preview. Published as a pre-release; the MSI gets version `X.Y.Z.N`
  (MSI versions are numeric).

`.github/workflows/release.yml` then signs the installers for the updater, attaches `latest.json`
(made by `scripts/update-manifest.mjs`) to the release, and moves the Preview channel manifest to
this version **if it is newer** than the one there. So a stable release newer than the last preview
reaches Preview users too, and a stable hotfix of an older line does not push previews back.

### Signing key (once)

Updates must be signed. Without the key a release is still built, just not offered by the updater,
and builds without the public key show *обновления выключены* in the settings.

```bash
cd app
npx tauri signer generate -w ~/.tauri/movie-library.key   # asks for a password
```

- put the content of `~/.tauri/movie-library.key.pub` into `plugins.updater.pubkey` in
  `app/src-tauri/tauri.conf.json` and commit it;
- add repository secrets `TAURI_SIGNING_PRIVATE_KEY` (content of `movie-library.key`) and
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`;
- keep the private key safe: if it is lost, installed apps cannot accept updates signed with a
  new key, and users must reinstall once.

The first release with updates must be installed by hand; it updates itself from then on.
