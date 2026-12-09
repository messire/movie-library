use std::path::Path;

use ml_db::{Db, DbError, Folder, ScannedFile, SyncReport};

use crate::{ScanError, guess_title, scan_folder};

#[derive(Debug, thiserror::Error)]
pub enum LibraryError {
    #[error(transparent)]
    Scan(#[from] ScanError),
    #[error(transparent)]
    Db(#[from] DbError),
}

/// Scans a library folder and records the result in the database.
pub fn sync_folder(db: &Db, folder: &Folder) -> Result<SyncReport, LibraryError> {
    let files: Vec<ScannedFile> = scan_folder(Path::new(&folder.path))?
        .into_iter()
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
    let folder = db.add_folder(&path.display().to_string())?;
    let report = sync_folder(db, &folder)?;
    Ok((db.folder(folder.id)?, report))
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
    fn does_not_save_a_missing_folder() {
        let db = Db::open_in_memory().unwrap();
        let missing = std::env::temp_dir().join("ml-library-test-does-not-exist");
        assert!(add_folder(&db, &missing).is_err());
        assert!(db.folders().unwrap().is_empty());
    }
}
