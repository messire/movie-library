use std::path::{Path, PathBuf};
use std::sync::Mutex;

use ml_db::{Db, DbError, DownloadStatus, Folder, ScannedFile, SyncReport};

use crate::{ScanError, guess_title, is_video_file, scan_folder};

#[derive(Debug, thiserror::Error)]
pub enum LibraryError {
    #[error(transparent)]
    Scan(#[from] ScanError),
    #[error(transparent)]
    Db(#[from] DbError),
    /// One library folder inside another would make both claim the same files.
    #[error("{path} overlaps library folder {existing}")]
    Overlaps { path: String, existing: String },
}

/// One scan at a time: a scan's file list is taken before its database write, so two
/// overlapping scans could let the older list overwrite the newer one.
static SCAN: Mutex<()> = Mutex::new(());

/// Files of downloads that are not finished yet (torrents write straight to their final
/// names), which must not show up in the library.
fn unfinished_downloads(db: &Db) -> Result<Vec<PathBuf>, LibraryError> {
    Ok(db
        .downloads()?
        .into_iter()
        .filter(|d| d.status != DownloadStatus::Completed)
        .filter_map(|d| d.path.map(PathBuf::from))
        .collect())
}

/// Scans a library folder and records the result in the database.
pub fn sync_folder(db: &Db, folder: &Folder) -> Result<SyncReport, LibraryError> {
    let _scan = SCAN
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let unfinished = unfinished_downloads(db)?;
    let files: Vec<ScannedFile> = scan_folder(Path::new(&folder.path))?
        .into_iter()
        .filter(|f| !unfinished.iter().any(|d| f.path.starts_with(d)))
        .map(|f| {
            let (title, year) = guess_title(&f.file_name);
            ScannedFile {
                path: f.path.display().to_string(),
                file_name: f.file_name,
                extension: f.extension,
                size: f.size,
                title,
                year,
            }
        })
        .collect();
    Ok(db.sync_folder(folder.id, &files)?)
}

/// Adds a folder to the library and scans it.
pub fn add_folder(db: &Db, path: &Path) -> Result<(Folder, SyncReport), LibraryError> {
    // Fail before saving a folder that does not exist.
    scan_folder(path)?;
    if let Some(existing) = db
        .folders()?
        .into_iter()
        .find(|f| overlaps(Path::new(&f.path), path))
    {
        return Err(LibraryError::Overlaps {
            path: path.display().to_string(),
            existing: existing.path,
        });
    }
    let folder = db.add_folder(&path.display().to_string())?;
    let report = sync_folder(db, &folder)?;
    Ok((db.folder(folder.id)?, report))
}

/// True when one folder is strictly inside the other. The same folder twice is fine:
/// adding it again just rescans it.
fn overlaps(a: &Path, b: &Path) -> bool {
    let key = |p: &Path| -> Vec<String> {
        p.components()
            .filter(|c| !matches!(c, std::path::Component::CurDir))
            .map(|c| {
                let s = c.as_os_str().to_string_lossy();
                if cfg!(windows) {
                    s.to_lowercase()
                } else {
                    s.into_owned()
                }
            })
            .collect()
    };
    let (a, b) = (key(a), key(b));
    a != b && (a.starts_with(&b) || b.starts_with(&a))
}

/// Rescans every library folder. A folder that is gone (unplugged drive) does not stop the
/// others; its error is returned next to its path.
pub fn sync_all(db: &Db) -> Result<(SyncReport, Vec<(String, LibraryError)>), LibraryError> {
    let mut total = SyncReport::default();
    let mut errors = Vec::new();
    for folder in db.folders()? {
        match sync_folder(db, &folder) {
            Ok(r) => {
                total.added += r.added;
                total.updated += r.updated;
                total.missing += r.missing;
            }
            Err(e) => errors.push((folder.path, e)),
        }
    }
    Ok((total, errors))
}

/// Brings a finished download into the library: rescans the library folder that holds it, or
/// adds `fallback_folder` (the download's folder) to the library first. Returns `None` when
/// the download has no video in it (an archive, a document, …).
pub fn import_download(
    db: &Db,
    path: &Path,
    fallback_folder: &Path,
) -> Result<Option<SyncReport>, LibraryError> {
    let has_video = if path.is_dir() {
        !scan_folder(path)?.is_empty()
    } else {
        is_video_file(path)
    };
    if !has_video {
        return Ok(None);
    }
    let holder = db
        .folders()?
        .into_iter()
        .filter(|f| path.starts_with(&f.path))
        .max_by_key(|f| f.path.len());
    let report = match holder {
        Some(folder) => sync_folder(db, &folder)?,
        None => match add_folder(db, fallback_folder) {
            Ok((_, report)) => report,
            // The download folder holds (or sits inside) another library folder, and
            // the file is not in it: leave the library as it is.
            Err(LibraryError::Overlaps { .. }) => return Ok(None),
            Err(e) => return Err(e),
        },
    };
    Ok(Some(report))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn adds_and_rescans_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("The.Matrix.1999.1080p.mkv"), b"123").unwrap();
        let db = Db::open_in_memory().unwrap();

        let (folder, report) = add_folder(&db, dir.path()).unwrap();
        assert_eq!((folder.movie_count, report.added), (1, 1));
        let m = &db.movies(None).unwrap()[0];
        assert_eq!((m.title.as_str(), m.year), ("The Matrix", Some(1999)));

        fs::write(dir.path().join("Alien (1979).mp4"), b"1").unwrap();
        let (total, errors) = sync_all(&db).unwrap();
        assert!(errors.is_empty());
        assert_eq!(total.added, 1);
    }

    #[test]
    fn leaves_out_unfinished_downloads() {
        use ml_db::{DownloadKind, NewDownload};

        let dir = tempfile::tempdir().unwrap();
        let db = Db::open_in_memory().unwrap();
        let running = dir.path().join("Solaris (1972)");
        fs::create_dir_all(&running).unwrap();
        fs::write(running.join("Solaris.mkv"), b"half").unwrap();
        let d = db
            .insert_download(&NewDownload {
                kind: DownloadKind::Torrent,
                source: "magnet:?xt=urn:btih:abc".into(),
                dir: dir.path().display().to_string(),
                name: None,
            })
            .unwrap();
        db.save_download_progress(
            d.id,
            4,
            Some(8),
            None,
            Some(running.to_str().unwrap()),
            None,
        )
        .unwrap();
        fs::write(dir.path().join("Alien (1979).mkv"), b"1").unwrap();

        let (folder, report) = add_folder(&db, dir.path()).unwrap();
        assert_eq!((folder.movie_count, report.added), (1, 1));

        // Once it is finished, a rescan picks it up.
        db.set_download_status(d.id, DownloadStatus::Completed, None)
            .unwrap();
        let (report, _) = sync_all(&db).unwrap();
        assert_eq!(report.added, 1);
    }

    #[test]
    fn imports_downloads_into_the_library() {
        let dir = tempfile::tempdir().unwrap();
        let downloads = dir.path().join("Downloads");
        fs::create_dir_all(downloads.join("Series.S01")).unwrap();
        let db = Db::open_in_memory().unwrap();

        // Not a video: nothing happens.
        fs::write(downloads.join("notes.zip"), b"z").unwrap();
        assert!(
            import_download(&db, &downloads.join("notes.zip"), &downloads)
                .unwrap()
                .is_none()
        );
        assert!(db.folders().unwrap().is_empty());

        // First video: the download folder joins the library.
        fs::write(downloads.join("Alien.1979.mkv"), b"1").unwrap();
        let r = import_download(&db, &downloads.join("Alien.1979.mkv"), &downloads).unwrap();
        assert_eq!(r.unwrap().added, 1);
        assert_eq!(db.folders().unwrap().len(), 1);

        // A torrent folder inside it: the same library folder is rescanned.
        fs::write(downloads.join("Series.S01").join("e01.mp4"), b"1").unwrap();
        let r = import_download(&db, &downloads.join("Series.S01"), &downloads).unwrap();
        assert_eq!(r.unwrap().added, 1);
        assert_eq!(db.folders().unwrap().len(), 1);
        assert_eq!(db.movies(None).unwrap().len(), 2);

        // The download folder would contain an existing library folder: skipped.
        let db = Db::open_in_memory().unwrap();
        fs::create_dir_all(downloads.join("Kept")).unwrap();
        add_folder(&db, &downloads.join("Kept")).unwrap();
        let r = import_download(&db, &downloads.join("Alien.1979.mkv"), &downloads).unwrap();
        assert!(r.is_none());
        assert_eq!(db.folders().unwrap().len(), 1);
    }

    #[test]
    fn rejects_nested_folders() {
        let dir = tempfile::tempdir().unwrap();
        let inner = dir.path().join("Sci-Fi");
        fs::create_dir(&inner).unwrap();
        fs::write(inner.join("Alien (1979).mp4"), b"1").unwrap();
        let db = Db::open_in_memory().unwrap();

        add_folder(&db, &inner).unwrap();
        assert!(matches!(
            add_folder(&db, dir.path()),
            Err(LibraryError::Overlaps { .. })
        ));
        // Re-adding the same folder is a rescan, not an overlap.
        add_folder(&db, &inner).unwrap();
        assert_eq!(db.folders().unwrap().len(), 1);

        let db = Db::open_in_memory().unwrap();
        add_folder(&db, dir.path()).unwrap();
        assert!(matches!(
            add_folder(&db, &inner),
            Err(LibraryError::Overlaps { .. })
        ));
        // A sibling whose name merely starts the same is not nested.
        let sibling = dir.path().with_extension("more");
        fs::create_dir_all(&sibling).unwrap();
        add_folder(&db, &sibling).unwrap();
        fs::remove_dir_all(&sibling).unwrap();
    }

    #[test]
    fn does_not_save_a_missing_folder() {
        let db = Db::open_in_memory().unwrap();
        let missing = std::env::temp_dir().join("ml-library-test-does-not-exist");
        assert!(add_folder(&db, &missing).is_err());
        assert!(db.folders().unwrap().is_empty());
    }
}
