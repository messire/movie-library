use std::path::PathBuf;

use serde::Serialize;

/// A video file found on disk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoFile {
    /// Full path of the file.
    pub path: PathBuf,
    /// File name with extension.
    pub file_name: String,
    /// Lower-case extension without the dot, for example `mkv`.
    pub extension: String,
    /// Size in bytes.
    pub size: u64,
}
