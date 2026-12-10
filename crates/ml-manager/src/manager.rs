use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use ml_db::{Db, DbError, DownloadKind, DownloadRecord, DownloadStatus, NewDownload};
use ml_download::{DownloadError, DownloadHandle, DownloadRequest, Engine, ResumeState};
use serde::Serialize;
use tokio::runtime::Handle;

use crate::DownloadSettings;

#[derive(Debug, thiserror::Error)]
pub enum ManagerError {
    #[error(transparent)]
    Db(#[from] DbError),
    #[error("{0}")]
    Invalid(String),
}

/// Called with each download that finished successfully.
pub type OnComplete = Arc<dyn Fn(&DownloadRecord) + Send + Sync>;

/// A download as the UI shows it: the stored record plus live numbers.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadView {
    #[serde(flatten)]
    pub record: DownloadRecord,
    /// Bytes per second, while running.
    pub speed: u64,
    pub connections: u32,
}

const STOP_NONE: u8 = 0;
const STOP_PAUSE: u8 = 1;
const STOP_REMOVE: u8 = 2;

/// How often running downloads save their state.
const CHECKPOINT: Duration = Duration::from_secs(2);

struct Active {
    handle: DownloadHandle,
    speed: Arc<AtomicU64>,
    stop: Arc<AtomicU8>,
}

struct Inner {
    db: Arc<Db>,
    engine: Engine,
    rt: Handle,
    active: Mutex<HashMap<i64, Active>>,
    settings: Mutex<DownloadSettings>,
    on_complete: Mutex<Option<OnComplete>>,
}

/// The download manager. Cheap to clone.
#[derive(Clone)]
pub struct Manager {
    inner: Arc<Inner>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl Manager {
    /// Loads settings, puts downloads interrupted by the last exit back in the queue, and
    /// starts the queue. `default_dir` is used when no download folder is set.
    pub fn new(
        db: Arc<Db>,
        engine: Engine,
        rt: Handle,
        default_dir: &Path,
    ) -> Result<Self, ManagerError> {
        let mut settings: DownloadSettings = db
            .setting(DownloadSettings::KEY)?
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        if settings.download_dir.is_empty() {
            settings.download_dir = default_dir.display().to_string();
        }
        let settings = settings.normalized();
        engine.global_limiter().set_limit(settings.speed_limit);
        db.requeue_interrupted_downloads()?;
        let manager = Self {
            inner: Arc::new(Inner {
                db,
                engine,
                rt,
                active: Mutex::new(HashMap::new()),
                settings: Mutex::new(settings),
                on_complete: Mutex::new(None),
            }),
        };
        manager.schedule();
        Ok(manager)
    }

    pub fn set_on_complete(&self, f: OnComplete) {
        *lock(&self.inner.on_complete) = Some(f);
    }

    #[must_use]
    pub fn settings(&self) -> DownloadSettings {
        lock(&self.inner.settings).clone()
    }

    pub fn set_settings(
        &self,
        settings: DownloadSettings,
    ) -> Result<DownloadSettings, ManagerError> {
        let mut settings = settings.normalized();
        if settings.download_dir.trim().is_empty() {
            settings.download_dir = self.settings().download_dir;
        }
        self.inner.db.set_setting(
            DownloadSettings::KEY,
            &serde_json::to_string(&settings).unwrap_or_default(),
        )?;
        self.inner
            .engine
            .global_limiter()
            .set_limit(settings.speed_limit);
        *lock(&self.inner.settings) = settings.clone();
        self.schedule();
        Ok(settings)
    }

    /// Adds a download by address. `dir` overrides the download folder.
    pub fn add(&self, source: &str, dir: Option<&str>) -> Result<DownloadRecord, ManagerError> {
        let source = source.trim();
        let kind = detect_kind(source)?;
        let dir = dir
            .map(str::trim)
            .filter(|d| !d.is_empty())
            .map_or_else(|| self.settings().download_dir, str::to_string);
        // A name to show until the server tells the real one.
        let name = match kind {
            DownloadKind::Http => ml_download::file_name_from_url(source),
            DownloadKind::Torrent => None,
        };
        let record = self.inner.db.insert_download(&NewDownload {
            kind,
            source: source.to_string(),
            dir,
            name,
        })?;
        self.schedule();
        Ok(self.inner.db.download(record.id)?)
    }

    /// All downloads, newest first, with live speed for running ones.
    pub fn list(&self) -> Result<Vec<DownloadView>, ManagerError> {
        let records = self.inner.db.downloads()?;
        let active = lock(&self.inner.active);
        Ok(records
            .into_iter()
            .map(|mut record| {
                let (speed, connections) = match active.get(&record.id) {
                    Some(a) => {
                        let p = a.handle.progress();
                        record.downloaded = p.downloaded;
                        record.total = p.total.or(record.total);
                        if let Some(path) = &p.path {
                            record.path = Some(path.display().to_string());
                            record.name =
                                path.file_name().map(|n| n.to_string_lossy().into_owned());
                        }
                        (a.speed.load(Ordering::Relaxed), p.connections)
                    }
                    None => (0, 0),
                };
                DownloadView {
                    record,
                    speed,
                    connections,
                }
            })
            .collect())
    }

    pub fn pause(&self, id: i64) -> Result<(), ManagerError> {
        if let Some(a) = lock(&self.inner.active).get(&id) {
            a.stop.store(STOP_PAUSE, Ordering::SeqCst);
            a.handle.pause();
            return Ok(());
        }
        let r = self.inner.db.download(id)?;
        if r.status == DownloadStatus::Queued {
            self.inner
                .db
                .set_download_status(id, DownloadStatus::Paused, None)?;
        }
        Ok(())
    }

    /// Puts a paused or failed download back in the queue.
    pub fn resume(&self, id: i64) -> Result<(), ManagerError> {
        let r = self.inner.db.download(id)?;
        if matches!(r.status, DownloadStatus::Paused | DownloadStatus::Failed) {
            self.inner
                .db
                .set_download_status(id, DownloadStatus::Queued, None)?;
            self.schedule();
        }
        Ok(())
    }

    /// Removes a download from the list. With `delete_files`, also deletes the downloaded
    /// file; a partial file is always deleted.
    pub fn remove(&self, id: i64, delete_files: bool) -> Result<(), ManagerError> {
        let record = self.inner.db.download(id)?;
        let active = lock(&self.inner.active).remove(&id);
        if let Some(a) = active {
            a.stop.store(STOP_REMOVE, Ordering::SeqCst);
            a.handle.cancel();
        } else if let Some(path) = &record.path {
            let _ = std::fs::remove_file(part_path(path));
        }
        if delete_files
            && record.status == DownloadStatus::Completed
            && let Some(path) = &record.path
        {
            let _ = std::fs::remove_file(path);
        }
        self.inner.db.delete_download(id)?;
        self.schedule();
        Ok(())
    }

    /// Starts queued downloads while there are free slots.
    fn schedule(&self) {
        let max = self.settings().max_active as usize;
        let mut active = lock(&self.inner.active);
        while active.len() < max {
            let next = match self.inner.db.next_queued_download() {
                Ok(Some(r)) => r,
                Ok(None) => break,
                Err(_) => break,
            };
            if let Err(e) = self.start(&next, &mut active) {
                let _ = self.inner.db.set_download_status(
                    next.id,
                    DownloadStatus::Failed,
                    Some(&e.to_string()),
                );
            }
        }
    }

    fn start(
        &self,
        record: &DownloadRecord,
        active: &mut HashMap<i64, Active>,
    ) -> Result<(), ManagerError> {
        match record.kind {
            DownloadKind::Http => {}
            DownloadKind::Torrent => {
                return Err(ManagerError::Invalid(
                    "торренты пока не поддерживаются".into(),
                ));
            }
        }
        let resume: Option<ResumeState> = record
            .resume
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok());
        let mut req = DownloadRequest::new(&record.source, &record.dir);
        req.connections = self.settings().connections;
        let handle = self.inner.engine.start(req, resume);
        self.inner
            .db
            .set_download_status(record.id, DownloadStatus::Running, None)?;
        let speed = Arc::new(AtomicU64::new(0));
        let stop = Arc::new(AtomicU8::new(STOP_NONE));
        active.insert(
            record.id,
            Active {
                handle: handle.clone(),
                speed: speed.clone(),
                stop: stop.clone(),
            },
        );
        let manager = self.clone();
        let id = record.id;
        self.inner
            .rt
            .spawn(async move { manager.watch(id, handle, speed, stop).await });
        Ok(())
    }

    /// Follows a running download: speed, periodic saves, and the outcome.
    async fn watch(
        &self,
        id: i64,
        handle: DownloadHandle,
        speed: Arc<AtomicU64>,
        stop: Arc<AtomicU8>,
    ) {
        let mut last = (Instant::now(), handle.progress().downloaded);
        let mut last_save = Instant::now();
        let result = loop {
            tokio::select! {
                r = handle.wait() => break r,
                () = tokio::time::sleep(Duration::from_millis(500)) => {
                    let now = Instant::now();
                    let p = handle.progress();
                    let dt = now.duration_since(last.0).as_secs_f64();
                    if dt > 0.0 {
                        let current = p.downloaded.saturating_sub(last.1) as f64 / dt;
                        let old = speed.load(Ordering::Relaxed) as f64;
                        let smoothed = if old == 0.0 { current } else { old * 0.7 + current * 0.3 };
                        speed.store(smoothed as u64, Ordering::Relaxed);
                    }
                    last = (now, p.downloaded);
                    if now.duration_since(last_save) >= CHECKPOINT {
                        self.save(id, &handle);
                        last_save = now;
                    }
                }
            }
        };

        let removed = stop.load(Ordering::SeqCst) == STOP_REMOVE;
        if !removed {
            self.save(id, &handle);
            let db = &self.inner.db;
            let outcome = match &result {
                Ok(done) => {
                    let path = done.path.display().to_string();
                    let name = done
                        .path
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned());
                    let _ = db.save_download_progress(
                        id,
                        done.size,
                        Some(done.size),
                        name.as_deref(),
                        Some(&path),
                        None,
                    );
                    db.set_download_status(id, DownloadStatus::Completed, None)
                }
                Err(DownloadError::Paused) => {
                    let status = if stop.load(Ordering::SeqCst) == STOP_PAUSE {
                        DownloadStatus::Paused
                    } else {
                        DownloadStatus::Queued
                    };
                    if handle.resume_state().is_none() {
                        let _ = db.clear_download_resume(id);
                    }
                    db.set_download_status(id, status, None)
                }
                Err(DownloadError::Cancelled) => Ok(()),
                Err(e) => db.set_download_status(id, DownloadStatus::Failed, Some(&describe(e))),
            };
            let _ = outcome;
        }
        lock(&self.inner.active).remove(&id);
        if result.is_ok()
            && !removed
            && let Ok(record) = self.inner.db.download(id)
        {
            let hook = lock(&self.inner.on_complete).clone();
            if let Some(hook) = hook {
                hook(&record);
            }
        }
        self.schedule();
    }

    fn save(&self, id: i64, handle: &DownloadHandle) {
        let p = handle.progress();
        let resume = handle
            .resume_state()
            .and_then(|s| serde_json::to_string(&s).ok());
        let path = p.path.as_ref().map(|p| p.display().to_string());
        let name = p
            .path
            .as_ref()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().into_owned());
        let _ = self.inner.db.save_download_progress(
            id,
            p.downloaded,
            p.total,
            name.as_deref(),
            path.as_deref(),
            resume.as_deref(),
        );
    }

    /// Waits until nothing is running (for tests and shutdown).
    pub async fn idle(&self) {
        while !lock(&self.inner.active).is_empty() {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

/// The error as the user reads it (the UI is in Russian).
fn describe(e: &DownloadError) -> String {
    match e {
        DownloadError::InvalidUrl(_) => "неверная ссылка".into(),
        DownloadError::Http { status: 404 | 410 } => "файл не найден на сервере".into(),
        DownloadError::Http { status: 401 | 403 } => "сервер не дал доступ к файлу".into(),
        DownloadError::Http { status } => format!("сервер ответил ошибкой {status}"),
        DownloadError::Network(m) => format!("ошибка сети: {m}"),
        DownloadError::Io(m) => format!("ошибка записи на диск: {m}"),
        DownloadError::Changed => "файл на сервере изменился".into(),
        DownloadError::Paused => "пауза".into(),
        DownloadError::Cancelled => "отменено".into(),
    }
}

fn part_path(path: &str) -> PathBuf {
    PathBuf::from(format!("{path}.part"))
}

fn detect_kind(source: &str) -> Result<DownloadKind, ManagerError> {
    if source.to_ascii_lowercase().starts_with("magnet:")
        || source.to_ascii_lowercase().ends_with(".torrent") && !source.contains("://")
    {
        return Ok(DownloadKind::Torrent);
    }
    let url = url::Url::parse(source)
        .map_err(|_| ManagerError::Invalid(format!("это не ссылка: {source}")))?;
    match url.scheme() {
        "http" | "https" => Ok(DownloadKind::Http),
        s => Err(ManagerError::Invalid(format!(
            "ссылки {s}: пока не поддерживаются"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_kinds() {
        assert_eq!(
            detect_kind("https://x.org/a.mkv").unwrap(),
            DownloadKind::Http
        );
        assert_eq!(
            detect_kind("magnet:?xt=urn:btih:abc").unwrap(),
            DownloadKind::Torrent
        );
        assert_eq!(
            detect_kind("C:\\files\\movie.torrent").unwrap(),
            DownloadKind::Torrent
        );
        assert_eq!(
            detect_kind("https://x.org/a.torrent").unwrap(),
            DownloadKind::Http
        );
        assert!(detect_kind("ftp://x.org/a").is_err());
        assert!(detect_kind("hello").is_err());
    }
}
