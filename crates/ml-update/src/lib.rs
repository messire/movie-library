//! Update channels: which manifest the app reads, which releases it offers, and the
//! database snapshot taken before an update is installed.
//!
//! The installer side (download, signature check, running the installer) is the Tauri
//! updater plugin in the app shell; everything that decides *what* to install lives here,
//! so it is tested without a WebView.

use std::fs;
use std::path::{Path, PathBuf};

use ml_db::Db;
use semver::Version;
use serde::{Deserialize, Serialize};

/// GitHub repository the releases come from.
pub const REPO_URL: &str = "https://github.com/messire/movie-library";

/// Tag of the pre-release that holds the Preview channel manifest (`latest.json`). The
/// release workflow overwrites the manifest on every release; see docs/updates.md.
pub const PREVIEW_MANIFEST_TAG: &str = "preview-channel";

/// Release channel the app follows.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Channel {
    /// Regular releases only.
    #[default]
    Stable,
    /// Pre-releases (`X.Y.Z-preview.N`) and, when they are newer, regular releases.
    Preview,
}

impl Channel {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Stable => "stable",
            Self::Preview => "preview",
        }
    }

    /// Parses a stored value; anything unknown is Stable.
    pub fn parse(s: &str) -> Self {
        match s {
            "preview" => Self::Preview,
            _ => Self::Stable,
        }
    }

    /// The update manifest of this channel.
    ///
    /// Stable uses GitHub's "latest release" link, which never points at a pre-release.
    /// Preview reads a manifest that the release workflow keeps on a fixed pre-release.
    pub fn manifest_url(self) -> String {
        match self {
            Self::Stable => format!("{REPO_URL}/releases/latest/download/latest.json"),
            Self::Preview => {
                format!("{REPO_URL}/releases/download/{PREVIEW_MANIFEST_TAG}/latest.json")
            }
        }
    }
}

/// What installing a release would do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum UpdateKind {
    /// A newer version.
    Upgrade,
    /// Back from a preview build to the current stable release (an older version number).
    Rollback,
}

/// Whether the app (at `current`) should offer `remote` from the manifest of `channel`.
///
/// - A newer version is always offered.
/// - On Stable, a preview build is offered the stable release even when it is older: this is
///   the way back after switching Preview → Stable. Once a stable build is installed this no
///   longer applies, so a rollback is offered only after a channel switch.
/// - Nothing else is offered (an older preview, or the same version).
pub fn offer(channel: Channel, current: &Version, remote: &Version) -> Option<UpdateKind> {
    if remote > current {
        return Some(UpdateKind::Upgrade);
    }
    let rollback = channel == Channel::Stable
        && !current.pre.is_empty()
        && remote.pre.is_empty()
        && remote < current;
    rollback.then_some(UpdateKind::Rollback)
}

/// Update settings, stored in the database.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSettings {
    pub channel: Channel,
    /// Check for updates when the app starts.
    pub auto_check: bool,
}

impl Default for UpdateSettings {
    fn default() -> Self {
        Self {
            channel: Channel::Stable,
            auto_check: true,
        }
    }
}

const CHANNEL_KEY: &str = "update_channel";
const AUTO_CHECK_KEY: &str = "update_auto_check";

impl UpdateSettings {
    pub fn load(db: &Db) -> ml_db::Result<Self> {
        let d = Self::default();
        Ok(Self {
            channel: db
                .setting(CHANNEL_KEY)?
                .map_or(d.channel, |s| Channel::parse(&s)),
            auto_check: db
                .setting(AUTO_CHECK_KEY)?
                .map_or(d.auto_check, |s| s != "0"),
        })
    }

    pub fn save(&self, db: &Db) -> ml_db::Result<()> {
        db.set_setting(CHANNEL_KEY, self.channel.as_str())?;
        db.set_setting(AUTO_CHECK_KEY, if self.auto_check { "1" } else { "0" })
    }
}

/// How many database snapshots to keep in the backup folder.
pub const BACKUPS_KEPT: usize = 5;

/// Saves a copy of the library database before an update is installed, as
/// `<dir>/library-<from>-to-<to>-<unix time>.db`, and keeps only the newest [`BACKUPS_KEPT`].
///
/// A preview build may add to the database schema; the copy is how to get the data back
/// exactly as it was if a rollback ever goes wrong. Returns the new file.
pub fn backup_database(
    db: &Db,
    dir: &Path,
    from: &str,
    to: &str,
    unix_time: i64,
) -> std::io::Result<PathBuf> {
    fs::create_dir_all(dir)?;
    let clean = |v: &str| -> String {
        v.chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '.' {
                    c
                } else {
                    '_'
                }
            })
            .collect()
    };
    let path = dir.join(format!(
        "library-{}-to-{}-{unix_time}.db",
        clean(from),
        clean(to)
    ));
    db.backup_to(&path).map_err(std::io::Error::other)?;
    prune_backups(dir, BACKUPS_KEPT)?;
    Ok(path)
}

/// Deletes all but the `keep` newest `library-*.db` snapshots in `dir` (by modification time).
fn prune_backups(dir: &Path, keep: usize) -> std::io::Result<()> {
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = fs::read_dir(dir)?
        .filter_map(Result::ok)
        .filter(|e| {
            let name = e.file_name();
            let name = name.to_string_lossy();
            name.starts_with("library-") && name.ends_with(".db")
        })
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .collect();
    files.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    for (_, path) in files.into_iter().skip(keep) {
        fs::remove_file(path)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(s: &str) -> Version {
        Version::parse(s).unwrap()
    }

    #[test]
    fn newer_versions_are_offered_on_both_channels() {
        for ch in [Channel::Stable, Channel::Preview] {
            assert_eq!(
                offer(ch, &v("1.0.0"), &v("1.1.0")),
                Some(UpdateKind::Upgrade)
            );
            assert_eq!(
                offer(ch, &v("1.1.0-preview.1"), &v("1.1.0-preview.2")),
                Some(UpdateKind::Upgrade)
            );
            // the stable release of a previewed version is newer than its previews
            assert_eq!(
                offer(ch, &v("1.1.0-preview.3"), &v("1.1.0")),
                Some(UpdateKind::Upgrade)
            );
        }
        assert_eq!(
            offer(Channel::Preview, &v("1.0.0"), &v("1.1.0-preview.1")),
            Some(UpdateKind::Upgrade)
        );
    }

    #[test]
    fn same_or_older_is_not_offered_except_the_way_back_to_stable() {
        assert_eq!(offer(Channel::Stable, &v("1.0.0"), &v("1.0.0")), None);
        assert_eq!(offer(Channel::Stable, &v("1.1.0"), &v("1.0.0")), None);
        assert_eq!(offer(Channel::Preview, &v("1.1.0"), &v("1.0.0")), None);
        // a preview build on the Preview channel is not moved back
        assert_eq!(
            offer(Channel::Preview, &v("1.1.0-preview.2"), &v("1.0.0")),
            None
        );
        assert_eq!(
            offer(
                Channel::Preview,
                &v("1.1.0-preview.2"),
                &v("1.1.0-preview.1")
            ),
            None
        );
    }

    #[test]
    fn a_preview_build_on_stable_is_offered_the_stable_release() {
        assert_eq!(
            offer(Channel::Stable, &v("1.1.0-preview.2"), &v("1.0.0")),
            Some(UpdateKind::Rollback)
        );
        assert_eq!(
            offer(Channel::Stable, &v("2.0.0-preview.1"), &v("1.4.2")),
            Some(UpdateKind::Rollback)
        );
        // never to another pre-release (the stable manifest has none, but be strict)
        assert_eq!(
            offer(
                Channel::Stable,
                &v("1.1.0-preview.2"),
                &v("1.1.0-preview.1")
            ),
            None
        );
    }

    #[test]
    fn channel_urls_and_parsing() {
        assert_eq!(
            Channel::Stable.manifest_url(),
            "https://github.com/messire/movie-library/releases/latest/download/latest.json"
        );
        assert_eq!(
            Channel::Preview.manifest_url(),
            "https://github.com/messire/movie-library/releases/download/preview-channel/latest.json"
        );
        assert_eq!(Channel::parse("preview"), Channel::Preview);
        assert_eq!(Channel::parse("stable"), Channel::Stable);
        assert_eq!(Channel::parse("nonsense"), Channel::Stable);
        assert_eq!(Channel::default(), Channel::Stable);
    }

    #[test]
    fn settings_default_to_stable_and_round_trip() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(
            UpdateSettings::load(&db).unwrap(),
            UpdateSettings::default()
        );
        assert_eq!(UpdateSettings::load(&db).unwrap().channel, Channel::Stable);
        let s = UpdateSettings {
            channel: Channel::Preview,
            auto_check: false,
        };
        s.save(&db).unwrap();
        assert_eq!(UpdateSettings::load(&db).unwrap(), s);
    }

    #[test]
    fn backups_are_readable_copies_and_only_the_newest_are_kept() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Db::open(&tmp.path().join("library.db")).unwrap();
        db.set_setting("marker", "kept").unwrap();
        let dir = tmp.path().join("backups");
        let mut made = Vec::new();
        for i in 0..(BACKUPS_KEPT + 2) {
            let p =
                backup_database(&db, &dir, "1.1.0-preview.1", "1.0.0", 1000 + i as i64).unwrap();
            // distinct modification times on coarse file systems
            let t =
                std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1000 + i as u64);
            fs::File::options()
                .write(true)
                .open(&p)
                .unwrap()
                .set_modified(t)
                .unwrap();
            made.push(p);
        }
        assert!(
            made.last()
                .unwrap()
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("library-1.1.0_preview.1-to-1.0.0-")
        );
        // one more call prunes with the times set above
        prune_backups(&dir, BACKUPS_KEPT).unwrap();
        let left: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .collect();
        assert_eq!(left.len(), BACKUPS_KEPT);
        assert!(!made[0].exists() && !made[1].exists());
        let copy = Db::open(made.last().unwrap()).unwrap();
        assert_eq!(copy.setting("marker").unwrap().as_deref(), Some("kept"));
    }
}
