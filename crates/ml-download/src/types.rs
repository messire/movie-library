use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// What to download and where.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    pub url: String,
    /// Folder to save into.
    pub dir: PathBuf,
    /// File name; `None` takes it from the server or the address.
    pub file_name: Option<String>,
    /// Parallel connections; `0` means the engine default.
    pub connections: u8,
    /// Bytes per second for this download; `0` means unlimited.
    pub speed_limit: u64,
}

impl DownloadRequest {
    #[must_use]
    pub fn new(url: impl Into<String>, dir: impl Into<PathBuf>) -> Self {
        Self {
            url: url.into(),
            dir: dir.into(),
            file_name: None,
            connections: 0,
            speed_limit: 0,
        }
    }
}

/// One range of the file: `[start, end)`, of which `[start, pos)` is on disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SegmentState {
    pub start: u64,
    pub pos: u64,
    pub end: u64,
}

/// Everything needed to continue a download after a pause or a restart of the app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResumeState {
    /// Address after redirects.
    pub final_url: String,
    pub total: u64,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    /// Final file path (the data is in this path plus `.part`).
    pub path: PathBuf,
    pub segments: Vec<SegmentState>,
}

impl ResumeState {
    #[must_use]
    pub fn downloaded(&self) -> u64 {
        self.segments.iter().map(|s| s.pos - s.start).sum()
    }
}

/// A live view of a download.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub downloaded: u64,
    /// `None` until the server reports a size (or if it never does).
    pub total: Option<u64>,
    /// Final file path, once known.
    pub path: Option<PathBuf>,
    pub connections: u32,
    pub resumable: bool,
}

/// A finished download.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Completed {
    pub path: PathBuf,
    pub size: u64,
}
