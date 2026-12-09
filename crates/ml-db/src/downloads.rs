use rusqlite::{OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::{Db, DbError, Result, now};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DownloadKind {
    Http,
    Torrent,
}

impl DownloadKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Http => "http",
            Self::Torrent => "torrent",
        }
    }

    fn parse(s: &str) -> Self {
        if s == "torrent" {
            Self::Torrent
        } else {
            Self::Http
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DownloadStatus {
    /// Waiting for a free slot.
    Queued,
    Running,
    Paused,
    Completed,
    Failed,
}

impl DownloadStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Running => "running",
            Self::Paused => "paused",
            Self::Completed => "completed",
            Self::Failed => "failed",
        }
    }

    fn parse(s: &str) -> Self {
        match s {
            "running" => Self::Running,
            "paused" => Self::Paused,
            "completed" => Self::Completed,
            "failed" => Self::Failed,
            _ => Self::Queued,
        }
    }
}

/// A download as stored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRecord {
    pub id: i64,
    pub kind: DownloadKind,
    /// Address, magnet link or `.torrent` path.
    pub source: String,
    /// Folder to save into.
    pub dir: String,
    /// File (or torrent) name, once known.
    pub name: Option<String>,
    /// Final path of the file (or the torrent's folder/file), once known.
    pub path: Option<String>,
    pub status: DownloadStatus,
    pub total: Option<u64>,
    pub downloaded: u64,
    pub error: Option<String>,
    /// Engine state for resuming, as JSON.
    #[serde(skip)]
    pub resume: Option<String>,
    pub added_at: i64,
    pub finished_at: Option<i64>,
}

/// A download to add.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewDownload {
    pub kind: DownloadKind,
    pub source: String,
    pub dir: String,
    pub name: Option<String>,
}

const COLUMNS: &str = "id, kind, source, dir, name, path, status, total, downloaded, error, resume, added_at, finished_at";

fn from_row(r: &Row<'_>) -> rusqlite::Result<DownloadRecord> {
    Ok(DownloadRecord {
        id: r.get(0)?,
        kind: DownloadKind::parse(&r.get::<_, String>(1)?),
        source: r.get(2)?,
        dir: r.get(3)?,
        name: r.get(4)?,
        path: r.get(5)?,
        status: DownloadStatus::parse(&r.get::<_, String>(6)?),
        total: r.get::<_, Option<i64>>(7)?.map(|v| v.max(0) as u64),
        downloaded: r.get::<_, i64>(8)?.max(0) as u64,
        error: r.get(9)?,
        resume: r.get(10)?,
        added_at: r.get(11)?,
        finished_at: r.get(12)?,
    })
}

fn to_i64(v: u64) -> i64 {
    i64::try_from(v).unwrap_or(i64::MAX)
}

impl Db {
    pub fn insert_download(&self, d: &NewDownload) -> Result<DownloadRecord> {
        let id = {
            let conn = self.conn();
            conn.execute(
                "INSERT INTO downloads (kind, source, dir, name, status, added_at)
                 VALUES (?1, ?2, ?3, ?4, 'queued', ?5)",
                params![d.kind.as_str(), d.source, d.dir, d.name, now()],
            )?;
            conn.last_insert_rowid()
        };
        self.download(id)
    }

    pub fn download(&self, id: i64) -> Result<DownloadRecord> {
        self.conn()
            .query_row(
                &format!("SELECT {COLUMNS} FROM downloads WHERE id = ?1"),
                [id],
                from_row,
            )
            .optional()?
            .ok_or_else(|| DbError::NotFound(format!("download {id}")))
    }

    /// All downloads, newest first.
    pub fn downloads(&self) -> Result<Vec<DownloadRecord>> {
        let conn = self.conn();
        let mut stmt =
            conn.prepare(&format!("SELECT {COLUMNS} FROM downloads ORDER BY id DESC"))?;
        let rows = stmt.query_map([], from_row)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The oldest queued download, if any.
    pub fn next_queued_download(&self) -> Result<Option<DownloadRecord>> {
        Ok(self
            .conn()
            .query_row(
                &format!(
                    "SELECT {COLUMNS} FROM downloads WHERE status = 'queued' ORDER BY id LIMIT 1"
                ),
                [],
                from_row,
            )
            .optional()?)
    }

    pub fn set_download_status(
        &self,
        id: i64,
        status: DownloadStatus,
        error: Option<&str>,
    ) -> Result<()> {
        let finished = (status == DownloadStatus::Completed).then(now);
        self.conn().execute(
            "UPDATE downloads SET status = ?1, error = ?2,
             finished_at = COALESCE(?3, finished_at) WHERE id = ?4",
            params![status.as_str(), error, finished, id],
        )?;
        Ok(())
    }

    /// Saves progress. `None` leaves a field as it is.
    pub fn save_download_progress(
        &self,
        id: i64,
        downloaded: u64,
        total: Option<u64>,
        name: Option<&str>,
        path: Option<&str>,
        resume: Option<&str>,
    ) -> Result<()> {
        self.conn().execute(
            "UPDATE downloads SET downloaded = ?1, total = COALESCE(?2, total),
             name = COALESCE(?3, name), path = COALESCE(?4, path), resume = COALESCE(?5, resume)
             WHERE id = ?6",
            params![
                to_i64(downloaded),
                total.map(to_i64),
                name,
                path,
                resume,
                id
            ],
        )?;
        Ok(())
    }

    /// Forgets the saved engine state (the next start begins from zero).
    pub fn clear_download_resume(&self, id: i64) -> Result<()> {
        self.conn().execute(
            "UPDATE downloads SET resume = NULL, downloaded = 0 WHERE id = ?1",
            [id],
        )?;
        Ok(())
    }

    /// Downloads that were running when the app stopped go back to the queue.
    pub fn requeue_interrupted_downloads(&self) -> Result<usize> {
        Ok(self.conn().execute(
            "UPDATE downloads SET status = 'queued' WHERE status = 'running'",
            [],
        )?)
    }

    pub fn delete_download(&self, id: i64) -> Result<()> {
        self.conn()
            .execute("DELETE FROM downloads WHERE id = ?1", [id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn new(source: &str) -> NewDownload {
        NewDownload {
            kind: DownloadKind::Http,
            source: source.into(),
            dir: "/dl".into(),
            name: None,
        }
    }

    #[test]
    fn queue_order_and_status() {
        let db = Db::open_in_memory().unwrap();
        let a = db.insert_download(&new("http://a")).unwrap();
        let b = db.insert_download(&new("http://b")).unwrap();
        assert_eq!(a.status, DownloadStatus::Queued);
        assert_eq!(db.next_queued_download().unwrap().unwrap().id, a.id);

        db.set_download_status(a.id, DownloadStatus::Running, None)
            .unwrap();
        assert_eq!(db.next_queued_download().unwrap().unwrap().id, b.id);
        assert_eq!(db.downloads().unwrap()[0].id, b.id, "newest first");

        assert_eq!(db.requeue_interrupted_downloads().unwrap(), 1);
        assert_eq!(db.download(a.id).unwrap().status, DownloadStatus::Queued);
    }

    #[test]
    fn progress_and_completion() {
        let db = Db::open_in_memory().unwrap();
        let a = db.insert_download(&new("http://a")).unwrap();
        db.save_download_progress(
            a.id,
            10,
            Some(100),
            Some("a.mkv"),
            Some("/dl/a.mkv"),
            Some("{}"),
        )
        .unwrap();
        db.save_download_progress(a.id, 50, None, None, None, None)
            .unwrap();
        let r = db.download(a.id).unwrap();
        assert_eq!((r.downloaded, r.total), (50, Some(100)));
        assert_eq!(r.name.as_deref(), Some("a.mkv"));
        assert_eq!(r.resume.as_deref(), Some("{}"));

        db.set_download_status(a.id, DownloadStatus::Completed, None)
            .unwrap();
        let r = db.download(a.id).unwrap();
        assert!(r.finished_at.is_some());

        db.clear_download_resume(a.id).unwrap();
        assert_eq!(db.download(a.id).unwrap().resume, None);
        db.delete_download(a.id).unwrap();
        assert!(db.downloads().unwrap().is_empty());
    }
}
