//! Download commands.

use ml_db::{DownloadRecord, DownloadStatus};
use ml_manager::{DownloadSettings, DownloadView};
use tauri::State;

use crate::{AppState, blocking};

#[tauri::command]
pub async fn list_downloads(state: State<'_, AppState>) -> Result<Vec<DownloadView>, String> {
    let m = state.downloads.clone();
    blocking(move || m.list()).await
}

#[tauri::command]
pub async fn add_download(
    state: State<'_, AppState>,
    source: String,
    dir: Option<String>,
) -> Result<DownloadRecord, String> {
    let m = state.downloads.clone();
    blocking(move || m.add(&source, dir.as_deref())).await
}

#[tauri::command]
pub async fn pause_download(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let m = state.downloads.clone();
    blocking(move || m.pause(id)).await
}

#[tauri::command]
pub async fn resume_download(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let m = state.downloads.clone();
    blocking(move || m.resume(id)).await
}

#[tauri::command]
pub async fn remove_download(
    state: State<'_, AppState>,
    id: i64,
    delete_files: bool,
) -> Result<(), String> {
    let m = state.downloads.clone();
    blocking(move || m.remove(id, delete_files)).await
}

#[tauri::command]
pub fn download_settings(state: State<'_, AppState>) -> DownloadSettings {
    state.downloads.settings()
}

#[tauri::command]
pub async fn set_download_settings(
    state: State<'_, AppState>,
    settings: DownloadSettings,
) -> Result<DownloadSettings, String> {
    let m = state.downloads.clone();
    blocking(move || m.set_settings(settings)).await
}

/// Path of a finished download, looked up by id so the UI cannot open arbitrary paths.
async fn finished_path(state: &State<'_, AppState>, id: i64) -> Result<String, String> {
    let db = state.db.clone();
    let record = blocking(move || db.download(id)).await?;
    match (record.status, record.path) {
        (DownloadStatus::Completed, Some(path)) => Ok(path),
        _ => Err("the download is not finished".into()),
    }
}

#[tauri::command]
pub async fn open_download(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let path = finished_path(&state, id).await?;
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn reveal_download(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let path = finished_path(&state, id).await?;
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
}
