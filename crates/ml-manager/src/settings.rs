use serde::{Deserialize, Serialize};

/// User settings for downloads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DownloadSettings {
    /// Where new downloads go.
    pub download_dir: String,
    /// Downloads running at the same time.
    pub max_active: u32,
    /// Total bytes per second for all downloads; `0` means unlimited.
    pub speed_limit: u64,
    /// Connections per HTTP download.
    pub connections: u8,
    /// Add finished videos to the library.
    pub add_to_library: bool,
}

impl Default for DownloadSettings {
    fn default() -> Self {
        Self {
            download_dir: String::new(),
            max_active: 3,
            speed_limit: 0,
            connections: 8,
            add_to_library: true,
        }
    }
}

impl DownloadSettings {
    pub(crate) const KEY: &'static str = "downloads";

    pub(crate) fn normalized(mut self) -> Self {
        self.max_active = self.max_active.clamp(1, 20);
        self.connections = self.connections.clamp(1, 32);
        self
    }
}
