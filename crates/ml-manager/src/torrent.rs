//! Torrent downloads in the queue: added to the torrent session, followed until finished, and
//! then left seeding (a finished torrent no longer takes a queue slot).

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU8, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use ml_db::{DownloadRecord, DownloadStatus};
use ml_torrent::{TorrentAdd, TorrentClient, TorrentError, TorrentProgress, TorrentState};
use serde::{Deserialize, Serialize};

use crate::manager::{
    Active, CHECKPOINT, Job, STOP_NONE, STOP_PAUSE, STOP_REMOVE, STOP_REMOVE_FILES, lock,
};
use crate::{Manager, ManagerError};

/// What a torrent download keeps in the `resume` column.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TorrentResume {
    info_hash: String,
}

fn saved_hash(record: &DownloadRecord) -> Option<String> {
    record
        .resume
        .as_deref()
        .and_then(|r| serde_json::from_str::<TorrentResume>(r).ok())
        .map(|r| r.info_hash)
}

impl Manager {
    fn torrents(&self) -> Result<TorrentClient, ManagerError> {
        self.inner.torrents.clone().ok_or_else(|| {
            ManagerError::Invalid("торренты недоступны: клиент не запустился".into())
        })
    }

    pub(crate) fn start_torrent(
        &self,
        record: &DownloadRecord,
        active: &mut HashMap<i64, Active>,
    ) -> Result<(), ManagerError> {
        let client = self.torrents()?;
        self.inner
            .db
            .set_download_status(record.id, DownloadStatus::Running, None)?;
        let snapshot = Arc::new(Mutex::new(None));
        let speed = Arc::new(AtomicU64::new(0));
        let stop = Arc::new(AtomicU8::new(STOP_NONE));
        active.insert(
            record.id,
            Active {
                job: Job::Torrent(snapshot.clone()),
                speed,
                stop: stop.clone(),
            },
        );
        let manager = self.clone();
        let record = record.clone();
        self.inner.rt.spawn(async move {
            manager.watch_torrent(client, record, snapshot, stop).await;
        });
        Ok(())
    }

    async fn watch_torrent(
        &self,
        client: TorrentClient,
        record: DownloadRecord,
        snapshot: Arc<Mutex<Option<TorrentProgress>>>,
        stop: Arc<AtomicU8>,
    ) {
        let id = record.id;
        let db = self.inner.db.clone();
        let stopped = || stop.load(Ordering::SeqCst);

        // A torrent the session already has (paused, or kept over a restart) is picked up by
        // its hash, so the original .torrent file is not needed again.
        let known = saved_hash(&record).filter(|h| client.contains(h));
        // Adding a magnet link waits for metadata from peers; keep an eye on pause/remove.
        let add = async {
            match known {
                Some(hash) => Ok(hash),
                None => {
                    let request = || TorrentAdd {
                        source: record.source.clone(),
                        output_dir: PathBuf::from(&record.dir),
                        paused: false,
                        peers: vec![],
                    };
                    match client.add(request()).await {
                        // The session still has this torrent from an earlier download (seeding,
                        // or kept after its entry was removed) and would keep saving into that
                        // old folder. If no other entry in the list owns it, move it here:
                        // drop it from the session (files stay) and add it again.
                        Err(TorrentError::ElsewhereManaged { info_hash, output }) => {
                            let owned = db.downloads().unwrap_or_default().iter().any(|r| {
                                r.id != id && saved_hash(r).as_deref() == Some(info_hash.as_str())
                            });
                            if owned {
                                Err(TorrentError::Other(format!(
                                    "этот торрент уже есть в списке загрузок и сохраняется в «{}»",
                                    output.display()
                                )))
                            } else {
                                client.remove(&info_hash, false).await?;
                                client.add(request()).await
                            }
                        }
                        r => r,
                    }
                }
            }
        };
        tokio::pin!(add);
        let added = loop {
            tokio::select! {
                r = &mut add => break Some(r),
                () = tokio::time::sleep(Duration::from_millis(300)) => {
                    if stopped() != STOP_NONE {
                        break None;
                    }
                }
            }
        };
        let hash = match added {
            None => {
                // Stopped while looking for metadata. The session may still have the torrent.
                if let Some(hash) = saved_hash(&record) {
                    self.finish_stop(&client, id, &hash, stopped()).await;
                } else if stopped() == STOP_PAUSE {
                    let _ = db.set_download_status(id, DownloadStatus::Paused, None);
                }
                self.leave(id);
                self.schedule();
                return;
            }
            Some(Err(e)) => {
                let _ = db.set_download_status(
                    id,
                    DownloadStatus::Failed,
                    Some(&format!("не удалось добавить торрент: {e}")),
                );
                self.leave(id);
                self.schedule();
                return;
            }
            Some(Ok(hash)) => hash,
        };
        let resume = serde_json::to_string(&TorrentResume {
            info_hash: hash.clone(),
        })
        .ok();
        let _ = db.save_download_progress(id, 0, None, None, None, resume.as_deref());
        // It may have been paused in the session (by us, before the app closed).
        let _ = client.resume(&hash).await;

        let mut last_save = Instant::now();
        loop {
            if stopped() != STOP_NONE {
                self.finish_stop(&client, id, &hash, stopped()).await;
                break;
            }
            let Ok(p) = client.progress(&hash) else {
                let _ = db.set_download_status(
                    id,
                    DownloadStatus::Failed,
                    Some("торрент пропал из сессии"),
                );
                break;
            };
            *lock(&snapshot) = Some(p.clone());
            let save = || {
                let path = p.content_path.as_ref().map(|c| c.display().to_string());
                let total = (p.total > 0).then_some(p.total);
                let _ = db.save_download_progress(
                    id,
                    p.downloaded,
                    total,
                    p.name.as_deref(),
                    path.as_deref(),
                    None,
                );
            };
            if p.finished {
                save();
                let _ = db.set_download_status(id, DownloadStatus::Completed, None);
                self.leave(id);
                self.completed(id);
                self.schedule();
                return;
            }
            // Resuming while the torrent still checked its files did not take; ask again.
            if p.state == TorrentState::Paused {
                let _ = client.resume(&hash).await;
            }
            if p.state == TorrentState::Error {
                save();
                let message = p.error.clone().unwrap_or_else(|| "ошибка торрента".into());
                let _ = db.set_download_status(id, DownloadStatus::Failed, Some(&message));
                break;
            }
            if last_save.elapsed() >= CHECKPOINT {
                save();
                last_save = Instant::now();
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        self.leave(id);
        self.schedule();
    }

    async fn finish_stop(&self, client: &TorrentClient, id: i64, hash: &str, stop: u8) {
        match stop {
            STOP_PAUSE => {
                let _ = client.pause(hash).await;
                let _ = self
                    .inner
                    .db
                    .set_download_status(id, DownloadStatus::Paused, None);
            }
            STOP_REMOVE | STOP_REMOVE_FILES => {
                let _ = client.remove(hash, stop == STOP_REMOVE_FILES).await;
            }
            _ => {}
        }
    }

    fn leave(&self, id: i64) {
        lock(&self.inner.active).remove(&id);
    }

    /// Removes a torrent that is not running (paused, failed or seeding) from the session.
    pub(crate) fn remove_torrent(&self, record: &DownloadRecord, delete_files: bool) {
        let (Some(client), Some(hash)) = (self.inner.torrents.clone(), saved_hash(record)) else {
            return;
        };
        self.inner.rt.spawn(async move {
            let _ = client.remove(&hash, delete_files).await;
        });
    }

    /// The session restores every torrent it knew; paused and failed ones should stay idle.
    pub(crate) fn hold_inactive_torrents(&self) {
        let Some(client) = self.inner.torrents.clone() else {
            return;
        };
        let Ok(records) = self.inner.db.downloads() else {
            return;
        };
        let hashes: Vec<String> = records
            .iter()
            .filter(|r| matches!(r.status, DownloadStatus::Paused | DownloadStatus::Failed))
            .filter_map(saved_hash)
            .collect();
        if hashes.is_empty() {
            return;
        }
        self.inner.rt.spawn(async move {
            for h in hashes {
                let _ = client.pause(&h).await;
            }
        });
    }
}
