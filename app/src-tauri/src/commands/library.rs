//! Library commands: folders, scans, movies.

use std::path::PathBuf;

use ml_db::{Folder, Movie, MovieDetails, SeriesDetails, SyncReport};
use ml_library::{PictureSettings, PictureStatus, Pictures};
use serde::Serialize;
use tauri::State;
use tauri::http::Response;

use crate::{AppState, blocking};

/// A movie as the UI shows it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovieItem {
    #[serde(flatten)]
    movie: Movie,
    size_text: String,
}

impl From<Movie> for MovieItem {
    fn from(movie: Movie) -> Self {
        Self {
            size_text: ml_library::format_size(movie.size),
            movie,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderError {
    path: String,
    message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RescanResult {
    report: SyncReport,
    errors: Vec<FolderError>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddFolderResult {
    folder: Folder,
    report: SyncReport,
}

#[tauri::command]
pub async fn library_folders(state: State<'_, AppState>) -> Result<Vec<Folder>, String> {
    let db = state.db.clone();
    blocking(move || db.folders()).await
}

#[tauri::command]
pub async fn add_library_folder(
    state: State<'_, AppState>,
    path: String,
) -> Result<AddFolderResult, String> {
    let db = state.db.clone();
    let r = blocking(move || {
        ml_library::add_folder(&db, &PathBuf::from(path))
            .map(|(folder, report)| AddFolderResult { folder, report })
    })
    .await;
    state.pictures.wake();
    r
}

#[tauri::command]
pub async fn remove_library_folder(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let (db, pictures) = (state.db.clone(), state.pictures.clone());
    blocking(move || {
        db.remove_folder(id)?;
        pictures.clean_up();
        Ok::<_, ml_db::DbError>(())
    })
    .await
}

#[tauri::command]
pub async fn rescan_library(state: State<'_, AppState>) -> Result<RescanResult, String> {
    let db = state.db.clone();
    let result = blocking(move || {
        ml_library::sync_all(&db).map(|(report, errors)| RescanResult {
            report,
            errors: errors
                .into_iter()
                .map(|(path, e)| FolderError {
                    path,
                    message: e.to_string(),
                })
                .collect(),
        })
    })
    .await;
    // New movies are in the library only now: let the worker look for them.
    state.pictures.wake();
    result
}

#[tauri::command]
pub async fn list_movies(
    state: State<'_, AppState>,
    search: Option<String>,
) -> Result<Vec<MovieItem>, String> {
    let db = state.db.clone();
    blocking(move || {
        db.movies(search.as_deref())
            .map(|v| v.into_iter().map(MovieItem::from).collect())
    })
    .await
}

#[tauri::command]
pub async fn update_movie(
    state: State<'_, AppState>,
    id: i64,
    details: MovieDetails,
) -> Result<MovieItem, String> {
    let db = state.db.clone();
    blocking(move || db.update_movie(id, &details).map(MovieItem::from)).await
}

/// Opens a library movie in the default player. Only paths known to the library can be
/// opened, so the UI cannot be used to launch arbitrary files.
#[tauri::command]
pub async fn open_movie(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let db = state.db.clone();
    let path = blocking(move || db.movie(id).map(|m| m.path)).await?;
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| e.to_string())
}

/// Shows a library movie in the file manager.
#[tauri::command]
pub async fn reveal_movie(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let db = state.db.clone();
    let path = blocking(move || db.movie(id).map(|m| m.path)).await?;
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
}

/// The answer of the `poster:` protocol: the picture file of a movie, or 404.
pub(crate) fn picture_response(pictures: &Pictures, id: Option<i64>) -> Response<Vec<u8>> {
    let bytes = id.and_then(|id| std::fs::read(pictures.file(id)).ok());
    let found = bytes.and_then(|b| ml_library::image_type(&b).map(|t| (t, b)));
    match found {
        Some((mime, body)) => Response::builder()
            .status(200)
            .header("Content-Type", mime)
            // The UI asks with ?v=<version>; a new picture gets a new URL.
            .header("Cache-Control", "max-age=31536000, immutable")
            .body(body),
        None => Response::builder().status(404).body(Vec::new()),
    }
    .unwrap_or_else(|_| Response::new(Vec::new()))
}

#[tauri::command]
pub async fn picture_status(state: State<'_, AppState>) -> Result<PictureStatus, String> {
    let p = state.pictures.clone();
    blocking(move || p.status()).await
}

#[tauri::command]
pub async fn set_picture_settings(
    state: State<'_, AppState>,
    settings: PictureSettings,
) -> Result<PictureStatus, String> {
    let p = state.pictures.clone();
    blocking(move || p.set_settings(&settings)).await
}

/// A new random frame from the film.
#[tauri::command]
pub async fn new_movie_frame(state: State<'_, AppState>, id: i64) -> Result<MovieItem, String> {
    let p = state.pictures.clone();
    blocking(move || p.new_frame(id).map(MovieItem::from)).await
}

/// The user's own image (a path picked in the open dialog).
#[tauri::command]
pub async fn set_movie_picture(
    state: State<'_, AppState>,
    id: i64,
    path: String,
) -> Result<MovieItem, String> {
    let p = state.pictures.clone();
    blocking(move || p.set_custom(id, &PathBuf::from(path)).map(MovieItem::from)).await
}

#[tauri::command]
pub async fn reset_movie_picture(state: State<'_, AppState>, id: i64) -> Result<MovieItem, String> {
    let p = state.pictures.clone();
    blocking(move || p.reset(id).map(MovieItem::from)).await
}

#[tauri::command]
pub async fn list_series(state: State<'_, AppState>) -> Result<Vec<SeriesDetails>, String> {
    let db = state.db.clone();
    blocking(move || db.series()).await
}

#[tauri::command]
pub async fn update_series(
    state: State<'_, AppState>,
    key: String,
    details: MovieDetails,
) -> Result<SeriesDetails, String> {
    let db = state.db.clone();
    blocking(move || db.update_series(&key, &details)).await
}
