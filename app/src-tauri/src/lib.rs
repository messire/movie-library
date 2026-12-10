//! Tauri shell: commands the UI calls and the app setup.

use std::path::PathBuf;

use serde::Serialize;

/// A row of the library table.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct VideoItem {
    path: String,
    file_name: String,
    extension: String,
    size: u64,
    size_text: String,
}

impl From<ml_library::VideoFile> for VideoItem {
    fn from(f: ml_library::VideoFile) -> Self {
        Self {
            path: f.path.display().to_string(),
            size_text: ml_library::format_size(f.size),
            file_name: f.file_name,
            extension: f.extension,
            size: f.size,
        }
    }
}

/// Scans a folder (with subfolders) for video files.
#[tauri::command]
async fn scan_folder(path: String) -> Result<Vec<VideoItem>, String> {
    tokio::task::spawn_blocking(move || ml_library::scan_folder(&PathBuf::from(path)))
        .await
        .map_err(|e| e.to_string())?
        .map(|files| files.into_iter().map(VideoItem::from).collect())
        .map_err(|e| e.to_string())
}

/// Starts the application.
///
/// # Panics
/// If the Tauri runtime cannot start (for example, no WebView2 on Windows).
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![scan_folder])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
