//! Tauri shell: app setup, shared state and the commands the UI calls.

mod commands;

use std::path::Path;
use std::sync::Arc;

use ml_db::Db;
use ml_download::{Engine, EngineConfig};
use tauri::{Emitter, Manager};

/// State shared by all commands.
pub struct AppState {
    pub db: Arc<Db>,
    pub downloads: ml_manager::Manager,
    pub pictures: ml_library::Pictures,
    /// Where the app keeps its data (database, torrents, pictures, backups).
    pub data_dir: std::path::PathBuf,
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
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(commands::updates::UpdateState::default())
        // Movie pictures: `poster://localhost/<movie id>` (http://poster.localhost/<id> on
        // Windows). Only files of the picture folder, by movie id, can be read this way.
        .register_asynchronous_uri_scheme_protocol("poster", |ctx, request, responder| {
            let pictures = ctx.app_handle().state::<AppState>().pictures.clone();
            let id = request.uri().path().trim_matches('/').parse::<i64>().ok();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(commands::library::picture_response(&pictures, id));
            });
        })
        .setup(|app| {
            // MOVIE_LIBRARY_DATA_DIR keeps all app data (library database, torrent state) in
            // another folder: used by the native end-to-end check (app/e2e/native.cjs) so it
            // never touches the user's own library; also handy for a portable setup.
            let dir = match std::env::var_os("MOVIE_LIBRARY_DATA_DIR") {
                Some(d) if !d.is_empty() => std::path::PathBuf::from(d),
                _ => app.path().app_data_dir()?,
            };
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

            // Finished videos go into the library; the UI is told to refresh.
            let (hook_db, hook_app, hook_mgr) =
                (db.clone(), app.handle().clone(), downloads.clone());
            downloads.set_on_complete(Arc::new(move |record| {
                if !hook_mgr.settings().add_to_library {
                    return;
                }
                let Some(path) = record.path.clone() else {
                    return;
                };
                let (db, app, dir) = (hook_db.clone(), hook_app.clone(), record.dir.clone());
                tauri::async_runtime::spawn_blocking(move || {
                    match ml_library::import_download(&db, Path::new(&path), Path::new(&dir)) {
                        Ok(Some(report)) => {
                            if let Some(state) = app.try_state::<AppState>() {
                                state.pictures.wake();
                            }
                            let _ = app.emit("library-changed", report);
                        }
                        Ok(None) => {}
                        Err(e) => eprintln!("could not add {path} to the library: {e}"),
                    }
                });
            }));

            let pictures = ml_library::Pictures::start(db.clone(), dir.join("pictures"))?;
            let hook_app = app.handle().clone();
            pictures.set_on_change(Arc::new(move |movie| {
                let _ = hook_app.emit("movie-changed", commands::library::MovieItem::from(movie));
            }));

            app.manage(AppState {
                db,
                downloads,
                pictures,
                data_dir: dir,
            });
            commands::updates::check_on_startup(app.handle());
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
            commands::library::picture_status,
            commands::library::set_picture_settings,
            commands::library::new_movie_frame,
            commands::library::set_movie_picture,
            commands::library::reset_movie_picture,
            commands::library::list_series,
            commands::library::update_series,
            commands::downloads::list_downloads,
            commands::downloads::add_download,
            commands::downloads::pause_download,
            commands::downloads::resume_download,
            commands::downloads::remove_download,
            commands::downloads::download_settings,
            commands::downloads::set_download_settings,
            commands::downloads::open_download,
            commands::downloads::reveal_download,
            commands::updates::update_status,
            commands::updates::set_update_settings,
            commands::updates::check_for_update,
            commands::updates::install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
