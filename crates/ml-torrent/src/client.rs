use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr};
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::Arc;

use librqbit::dht::{DhtPersistenceConfig, Id20};
use librqbit::{
    AddTorrent, AddTorrentOptions, AddTorrentResponse, ListenerOptions, ManagedTorrent, Session,
    SessionOptions, SessionPersistenceConfig, TorrentStatsState,
};
use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum TorrentError {
    #[error("unknown torrent {0}")]
    NotFound(String),
    /// The session already has this torrent, saving into another folder.
    #[error("torrent {info_hash} is already in the session, saving into {output}")]
    ElsewhereManaged { info_hash: String, output: PathBuf },
    #[error("{0}")]
    Other(String),
}

impl From<anyhow::Error> for TorrentError {
    fn from(e: anyhow::Error) -> Self {
        Self::Other(format!("{e:#}"))
    }
}

pub type Result<T> = std::result::Result<T, TorrentError>;

/// Client settings.
#[derive(Debug, Clone)]
pub struct TorrentConfig {
    /// Where the client keeps its state (torrent list, resume data, DHT nodes).
    pub state_dir: PathBuf,
    /// Default folder for torrents added without one.
    pub default_output: PathBuf,
    /// Port for incoming peers; `None` picks a free one.
    pub listen_port: Option<u16>,
    /// Find peers through the DHT (off only for tests).
    pub dht: bool,
}

/// What to add.
#[derive(Debug, Clone)]
pub struct TorrentAdd {
    /// A magnet link, a path to a `.torrent` file, or an http(s) link to one.
    pub source: String,
    /// Folder to save into.
    pub output_dir: PathBuf,
    /// Add without starting.
    pub paused: bool,
    /// Peers to try right away (in addition to trackers and the DHT).
    pub peers: Vec<SocketAddr>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TorrentState {
    /// Fetching metadata or checking files already on disk.
    Initializing,
    Live,
    Paused,
    Error,
}

/// A live view of a torrent.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentProgress {
    pub info_hash: String,
    pub name: Option<String>,
    pub state: TorrentState,
    pub downloaded: u64,
    pub total: u64,
    pub uploaded: u64,
    /// Bytes per second.
    pub download_speed: u64,
    pub upload_speed: u64,
    pub peers: u32,
    pub finished: bool,
    pub error: Option<String>,
    /// The torrent's file, or its folder for multi-file torrents; `None` until metadata is in.
    pub content_path: Option<PathBuf>,
}

/// A torrent session. Cheap to clone.
#[derive(Clone)]
pub struct TorrentClient {
    session: Arc<Session>,
}

impl TorrentClient {
    /// Starts the session. Torrents from the previous run are restored from `state_dir`.
    pub async fn start(config: TorrentConfig) -> Result<Self> {
        std::fs::create_dir_all(&config.state_dir)
            .map_err(|e| TorrentError::Other(e.to_string()))?;
        let dht = || {
            config.dht.then(|| librqbit::DhtSessionConfig {
                persistence: Some(DhtPersistenceConfig {
                    config_filename: Some(config.state_dir.join("dht.json")),
                    ..Default::default()
                }),
                ..Default::default()
            })
        };
        let options = |ipv4_only: bool| {
            let port = config.listen_port.unwrap_or(0);
            let listen_addr = if ipv4_only {
                SocketAddr::from((Ipv4Addr::UNSPECIFIED, port))
            } else {
                SocketAddr::from((Ipv6Addr::UNSPECIFIED, port))
            };
            SessionOptions {
                dht: dht(),
                fastresume: true,
                persistence: Some(SessionPersistenceConfig::Json {
                    folder: Some(config.state_dir.join("session")),
                }),
                listen: Some(ListenerOptions {
                    listen_addr,
                    ipv4_only,
                    ..Default::default()
                }),
                ipv4_only,
                disable_local_service_discovery: !config.dht,
                ..Default::default()
            }
        };
        // IPv6 and IPv4 peers when the system has IPv6, IPv4 only otherwise.
        let session =
            match Session::new_with_opts(config.default_output.clone(), options(false)).await {
                Ok(s) => s,
                Err(_) => Session::new_with_opts(config.default_output, options(true)).await?,
            };
        Ok(Self { session })
    }

    /// Port peers can connect to.
    #[must_use]
    pub fn listen_port(&self) -> Option<u16> {
        self.session.listen_addr().map(|a| a.port())
    }

    /// Adds a torrent and returns its info hash. For a magnet link this waits until the
    /// metadata arrives from peers. Adding a torrent that is already there returns its hash.
    pub async fn add(&self, add: TorrentAdd) -> Result<String> {
        let source = if is_remote(&add.source) {
            AddTorrent::from_url(add.source.clone())
        } else {
            let bytes = tokio::fs::read(&add.source)
                .await
                .map_err(|e| TorrentError::Other(format!("{}: {e}", add.source)))?;
            AddTorrent::TorrentFileBytes(bytes.into())
        };
        std::fs::create_dir_all(&add.output_dir).map_err(|e| TorrentError::Other(e.to_string()))?;
        let opts = AddTorrentOptions {
            paused: add.paused,
            output_folder: Some(add.output_dir.display().to_string()),
            overwrite: true,
            initial_peers: (!add.peers.is_empty()).then_some(add.peers),
            ..Default::default()
        };
        let handle = match self.session.add_torrent(source, Some(opts)).await? {
            AddTorrentResponse::Added(_, h) => h,
            // Already there: fine if it saves where asked; otherwise the caller decides (the
            // session would silently keep the old folder).
            AddTorrentResponse::AlreadyManaged(_, h) => {
                if !same_dir(h.output_folder(), &add.output_dir) {
                    return Err(TorrentError::ElsewhereManaged {
                        info_hash: h.info_hash().as_string(),
                        output: h.output_folder().to_path_buf(),
                    });
                }
                h
            }
            AddTorrentResponse::ListOnly(_) => {
                return Err(TorrentError::Other("unexpected list-only response".into()));
            }
        };
        Ok(handle.info_hash().as_string())
    }

    fn handle(&self, info_hash: &str) -> Result<Arc<ManagedTorrent>> {
        let id = Id20::from_str(info_hash).map_err(|_| TorrentError::NotFound(info_hash.into()))?;
        self.session
            .get(librqbit::api::TorrentIdOrHash::Hash(id))
            .ok_or_else(|| TorrentError::NotFound(info_hash.into()))
    }

    #[must_use]
    pub fn contains(&self, info_hash: &str) -> bool {
        self.handle(info_hash).is_ok()
    }

    pub fn progress(&self, info_hash: &str) -> Result<TorrentProgress> {
        let h = self.handle(info_hash)?;
        let stats = h.stats();
        let state = if stats.error.is_some() {
            TorrentState::Error
        } else {
            match stats.state {
                TorrentStatsState::Initializing { .. } => TorrentState::Initializing,
                TorrentStatsState::Live => TorrentState::Live,
                TorrentStatsState::Paused => TorrentState::Paused,
                TorrentStatsState::Error => TorrentState::Error,
            }
        };
        let (download_speed, upload_speed, peers) = stats.live.as_ref().map_or((0, 0, 0), |l| {
            (
                mbps_to_bytes(l.download_speed.mbps),
                mbps_to_bytes(l.upload_speed.mbps),
                l.snapshot.peer_stats.live,
            )
        });
        Ok(TorrentProgress {
            info_hash: info_hash.to_string(),
            name: h.name(),
            state,
            downloaded: stats.progress_bytes,
            total: stats.total_bytes,
            uploaded: stats.uploaded_bytes,
            download_speed,
            upload_speed,
            peers,
            finished: stats.finished,
            error: stats.error,
            content_path: content_path(&h),
        })
    }

    pub async fn pause(&self, info_hash: &str) -> Result<()> {
        let h = self.handle(info_hash)?;
        if matches!(
            h.stats().state,
            TorrentStatsState::Live | TorrentStatsState::Initializing { .. }
        ) {
            self.session.pause(&h).await?;
        }
        Ok(())
    }

    /// Starts a paused torrent. A torrent still checking its files is left alone: the session
    /// would accept the call but ignore it and stay paused once the check ends, so callers ask
    /// again while [`progress`](Self::progress) reports [`TorrentState::Paused`].
    pub async fn resume(&self, info_hash: &str) -> Result<()> {
        let h = self.handle(info_hash)?;
        // Go by the actual state: the session's own "paused" flag is cleared by an ignored
        // call, which would hide a torrent that never started.
        if matches!(h.stats().state, TorrentStatsState::Paused) {
            self.session.unpause(&h).await?;
        }
        Ok(())
    }

    /// Removes a torrent; with `delete_files` also its downloaded data.
    pub async fn remove(&self, info_hash: &str, delete_files: bool) -> Result<()> {
        let id = Id20::from_str(info_hash).map_err(|_| TorrentError::NotFound(info_hash.into()))?;
        self.session
            .delete(librqbit::api::TorrentIdOrHash::Hash(id), delete_files)
            .await?;
        Ok(())
    }

    /// Session-wide limits in bytes per second; `0` means unlimited.
    pub fn set_limits(&self, download_bps: u64, upload_bps: u64) {
        let nz = |v: u64| NonZeroU32::new(u32::try_from(v).unwrap_or(u32::MAX));
        self.session.ratelimits.set_download_bps(nz(download_bps));
        self.session.ratelimits.set_upload_bps(nz(upload_bps));
    }

    /// Stops the session, saving its state.
    pub async fn stop(&self) {
        self.session.stop().await;
    }
}

/// Same folder, ignoring separators, a trailing separator and (on Windows) letter case.
fn same_dir(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| {
        let s = p.display().to_string().replace('\\', "/");
        let s = s.trim_end_matches('/').to_string();
        if cfg!(windows) { s.to_lowercase() } else { s }
    };
    norm(a) == norm(b)
}

fn is_remote(source: &str) -> bool {
    let s = source.to_ascii_lowercase();
    s.starts_with("magnet:") || s.starts_with("http://") || s.starts_with("https://")
}

fn mbps_to_bytes(mbps: f64) -> u64 {
    // librqbit reports MiB/s.
    (mbps * 1024.0 * 1024.0).max(0.0) as u64
}

fn content_path(h: &ManagedTorrent) -> Option<PathBuf> {
    let out: &Path = h.output_folder();
    h.with_metadata(|m| {
        let files: Vec<&PathBuf> = m
            .file_infos
            .iter()
            .filter(|f| !f.attrs.padding)
            .map(|f| &f.relative_filename)
            .collect();
        match files.as_slice() {
            [single] => out.join(single),
            _ => {
                // Multi-file torrents live in a folder named after the torrent.
                let first = files.first().and_then(|f| f.components().next());
                first.map_or_else(|| out.to_path_buf(), |c| out.join(c))
            }
        }
    })
    .ok()
}
