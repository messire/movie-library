//! App updates from GitHub Releases, on the Stable or Preview channel (docs/updates.md).
//!
//! What to offer is decided by `ml_update`; the Tauri updater plugin downloads the
//! installer, checks its signature (and that the signed version is the announced one) and
//! runs it. On Windows the installer closes the app and starts the new version.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use ml_update::{Channel, UpdateKind, UpdateSettings};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime, State, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::{AppState, blocking};

/// The update found by the last check, kept for `install_update`.
#[derive(Default)]
pub struct UpdateState {
    pending: Mutex<Option<(Update, UpdateKind)>>,
    /// Bumped on every channel change: a check started before it must not replace
    /// `pending` (it read the old channel's manifest). Changed under the `pending` lock.
    generation: AtomicU64,
    installing: Mutex<bool>,
}

impl UpdateState {
    fn pending(&self) -> std::sync::MutexGuard<'_, Option<(Update, UpdateKind)>> {
        self.pending
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    current_version: String,
    #[serde(flatten)]
    settings: UpdateSettings,
    /// False when this build has no update signing key (a local build): updates are off.
    enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    current_version: String,
    kind: UpdateKind,
    channel: Channel,
    notes: Option<String>,
    /// Release date, Unix seconds.
    date: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

/// Whether the app was built with the updater's public key (release builds are).
fn updates_enabled<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|c| c.get("pubkey"))
        .and_then(|k| k.as_str())
        .is_some_and(|k| !k.trim().is_empty())
}

fn status<R: Runtime>(app: &AppHandle<R>, settings: UpdateSettings) -> UpdateStatus {
    UpdateStatus {
        current_version: app.package_info().version.to_string(),
        settings,
        enabled: updates_enabled(app),
    }
}

#[tauri::command]
pub async fn update_status(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<UpdateStatus, String> {
    let db = state.db.clone();
    let settings = blocking(move || UpdateSettings::load(&db)).await?;
    Ok(status(&app, settings))
}

#[tauri::command]
pub async fn set_update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    updates: State<'_, UpdateState>,
    settings: UpdateSettings,
) -> Result<UpdateStatus, String> {
    let db = state.db.clone();
    let previous = blocking(move || {
        let previous = UpdateSettings::load(&db)?;
        settings.save(&db).map(|()| previous)
    })
    .await?;
    if previous.channel != settings.channel {
        // a found update belongs to the old channel, and so do checks still running
        let mut pending = updates.pending();
        updates.generation.fetch_add(1, Ordering::SeqCst);
        *pending = None;
    }
    Ok(status(&app, settings))
}

/// Reads the manifest of the selected channel. `None`: nothing to install.
#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    state: State<'_, AppState>,
    updates: State<'_, UpdateState>,
) -> Result<Option<UpdateInfo>, String> {
    if !updates_enabled(&app) {
        return Err("В этой сборке обновления выключены: она собрана без ключа подписи.".into());
    }
    let generation = updates.generation.load(Ordering::SeqCst);
    let db = state.db.clone();
    let settings = blocking(move || UpdateSettings::load(&db)).await?;
    let channel = settings.channel;
    let url = Url::parse(&channel.manifest_url()).map_err(|e| e.to_string())?;
    let kind = Arc::new(Mutex::new(None));
    let seen = kind.clone();
    let updater = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|e| e.to_string())?
        .timeout(Duration::from_secs(30))
        .version_comparator(move |current, release| {
            let k = ml_update::offer(channel, &current, &release.version);
            *seen
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner) = k;
            k.is_some()
        })
        .build()
        .map_err(|e| e.to_string())?;
    let found = updater.check().await.map_err(|e| match e {
        // the manifest is missing: nothing has been published on this channel yet
        tauri_plugin_updater::Error::ReleaseNotFound => {
            "На этом канале ещё нет выпусков с автообновлением.".to_string()
        }
        e => format!("Не удалось проверить обновления: {e}"),
    })?;
    let kind = *kind
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let info = match (&found, kind) {
        (Some(u), Some(kind)) => Some(UpdateInfo {
            version: u.version.clone(),
            current_version: u.current_version.clone(),
            kind,
            channel,
            notes: u.body.clone(),
            date: u.date.map(|d| d.unix_timestamp()),
        }),
        _ => None,
    };
    let mut pending = updates.pending();
    if updates.generation.load(Ordering::SeqCst) != generation {
        // the channel changed while this check ran: its answer is for the old channel
        return Ok(None);
    }
    *pending = found.zip(kind);
    Ok(info)
}

/// Saves a copy of the database, downloads the update found by the last check and installs
/// it. Progress goes out as `update-progress` events. On Windows the installer closes the
/// app and starts the new version; elsewhere the app restarts itself.
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    updates: State<'_, UpdateState>,
) -> Result<(), String> {
    let Some((update, _kind)) = updates.pending().clone() else {
        return Err("Сначала проверьте обновления.".into());
    };
    {
        let mut busy = updates
            .installing
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if *busy {
            return Err("Обновление уже устанавливается.".into());
        }
        *busy = true;
    }
    let result = install(&app, &state, update).await;
    *updates
        .installing
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = false;
    result
}

async fn install(app: &AppHandle, state: &AppState, update: Update) -> Result<(), String> {
    let (db, dir) = (state.db.clone(), state.data_dir.join("backups"));
    let (from, to) = (update.current_version.clone(), update.version.clone());
    blocking(move || {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_secs() as i64);
        ml_update::backup_database(&db, &dir, &from, &to, now)
    })
    .await
    .map_err(|e| format!("Не удалось сохранить копию базы перед обновлением: {e}"))?;

    let mut downloaded = 0u64;
    let progress = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = progress.emit("update-progress", Progress { downloaded, total });
            },
            || {},
        )
        .await
        .map_err(|e| format!("Не удалось установить обновление: {e}"))?;
    // Windows never gets here (the installer has taken over); other systems restart now.
    app.restart();
}

/// Checks once at startup when the user left automatic checks on, and tells the UI.
pub fn check_on_startup(app: &AppHandle) {
    if !updates_enabled(app) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // let the window and the library load first
        sleep(Duration::from_secs(5)).await;
        let state = app.state::<AppState>();
        let db = state.db.clone();
        let auto = blocking(move || UpdateSettings::load(&db))
            .await
            .is_ok_and(|s| s.auto_check);
        if !auto {
            return;
        }
        match check_for_update(app.clone(), app.state(), app.state()).await {
            Ok(Some(info)) => {
                let _ = app.emit("update-available", info);
            }
            Ok(None) => {}
            Err(e) => eprintln!("update check: {e}"),
        }
    });
}

async fn sleep(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}
