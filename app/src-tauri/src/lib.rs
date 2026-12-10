//! Tauri shell: app setup, shared state and the commands the UI calls.

mod commands;

use std::sync::Arc;

use ml_db::Db;
use ml_download::{Engine, EngineConfig};
use tauri::Manager;

/// State shared by all commands.
pub struct AppState {
    pub db: Arc<Db>,
    pub downloads: ml_manager::Manager,
}

/// Runs blocking work (disk, database) off the async runtime and turns errors into strings
/// for the UI.
pub(crate) async fn blocking<T, E, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    E: std::fmt::Display + Send + 'static,
    F: FnOnce() -> Result<T, E> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// Starts the application.
///
/// # Panics
/// If the Tauri runtime cannot start (for example, no WebView2 on Windows).
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let db = Arc::new(Db::open(&dir.join("library.db"))?);

            let rt = tauri::async_runtime::handle().inner().clone();
            let engine = Engine::new(EngineConfig::default(), rt.clone())?;
            let download_dir = app
                .path()
                .download_dir()
                .unwrap_or_else(|_| dir.join("Downloads"));
            // Torrents are optional: if the client cannot start, HTTP downloads still work
            // and torrent downloads say why they fail.
            let torrents = tauri::async_runtime::block_on(ml_torrent::TorrentClient::start(
                ml_torrent::TorrentConfig {
                    state_dir: dir.join("torrents"),
                    default_output: download_dir.clone(),
                    listen_port: None,
                    dht: true,
                },
            ))
            .inspect_err(|e| eprintln!("torrent client did not start: {e}"))
            .ok();
            let downloads =
                ml_manager::Manager::new(db.clone(), engine, torrents, rt, &download_dir)?;

            app.manage(AppState { db, downloads });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::library::library_folders,
            commands::library::add_library_folder,
            commands::library::remove_library_folder,
            commands::library::rescan_library,
            commands::library::list_movies,
            commands::library::update_movie,
            commands::library::open_movie,
            commands::library::reveal_movie,
            commands::downloads::list_downloads,
            commands::downloads::add_download,
            commands::downloads::pause_download,
            commands::downloads::resume_download,
            commands::downloads::remove_download,
            commands::downloads::download_settings,
            commands::downloads::set_download_settings,
            commands::downloads::open_download,
            commands::downloads::reveal_download,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
