use std::collections::HashSet;

use rusqlite::{OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::{Db, DbError, Result, now};

/// A folder the library watches.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: i64,
    pub path: String,
    pub movie_count: i64,
}

/// A movie in the library.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Movie {
    pub id: i64,
    pub folder_id: Option<i64>,
    pub path: String,
    pub file_name: String,
    pub extension: String,
    pub size: u64,
    pub title: String,
    pub year: Option<i32>,
    pub rating: Option<u8>,
    pub genres: Vec<String>,
    pub comment: String,
    /// The file was not found on the last scan.
    pub missing: bool,
    pub added_at: i64,
    /// The movie's picture, if it has one.
    pub poster: Option<Poster>,
}

/// Where a movie's picture comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PosterKind {
    /// A frame taken from the film.
    Frame,
    /// An image the user picked.
    Custom,
}

impl PosterKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Frame => "frame",
            Self::Custom => "custom",
        }
    }
}

/// A movie's picture. The image itself is a file the app keeps; `version` changes with every
/// new picture, so the UI never shows a stale cached one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Poster {
    pub kind: PosterKind,
    pub version: i64,
}

/// The fields a user edits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MovieDetails {
    pub title: String,
    pub year: Option<i32>,
    /// 1 to 10.
    pub rating: Option<u8>,
    pub genres: Vec<String>,
    pub comment: String,
}

/// Details of a series, by the key the UI computes from the episodes' folder and name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeriesDetails {
    pub key: String,
    #[serde(flatten)]
    pub details: MovieDetails,
}

/// A video file as found by a scan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScannedFile {
    pub path: String,
    pub file_name: String,
    pub extension: String,
    pub size: u64,
    /// Title and year guessed from the file name; used only for new movies.
    pub title: String,
    pub year: Option<i32>,
}

/// What a folder sync changed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub added: usize,
    pub updated: usize,
    pub missing: usize,
}

const MOVIE_COLUMNS: &str = "id, folder_id, path, file_name, extension, size, title, year, rating, \
                             genres, comment, missing, added_at, poster, poster_version";

fn movie_from_row(r: &Row<'_>) -> rusqlite::Result<Movie> {
    let genres: String = r.get(9)?;
    Ok(Movie {
        id: r.get(0)?,
        folder_id: r.get(1)?,
        path: r.get(2)?,
        file_name: r.get(3)?,
        extension: r.get(4)?,
        size: r.get::<_, i64>(5)?.max(0) as u64,
        title: r.get(6)?,
        year: r.get(7)?,
        rating: r.get(8)?,
        genres: serde_json::from_str(&genres).unwrap_or_default(),
        comment: r.get(10)?,
        missing: r.get(11)?,
        added_at: r.get(12)?,
        poster: match r.get::<_, Option<String>>(13)?.as_deref() {
            Some("frame") => Some(Poster {
                kind: PosterKind::Frame,
                version: r.get(14)?,
            }),
            Some("custom") => Some(Poster {
                kind: PosterKind::Custom,
                version: r.get(14)?,
            }),
            _ => None,
        },
    })
}

impl Db {
    /// Adds a folder to the library; returns the existing one if the path is already there.
    pub fn add_folder(&self, path: &str) -> Result<Folder> {
        let conn = self.conn();
        conn.execute(
            "INSERT INTO folders (path, added_at) VALUES (?1, ?2) ON CONFLICT(path) DO NOTHING",
            params![path, now()],
        )?;
        let id: i64 = conn.query_row("SELECT id FROM folders WHERE path = ?1", [path], |r| {
            r.get(0)
        })?;
        drop(conn);
        self.folder(id)
    }

    pub fn folder(&self, id: i64) -> Result<Folder> {
        self.conn()
            .query_row(
                "SELECT f.id, f.path, (SELECT COUNT(*) FROM movies m WHERE m.folder_id = f.id)
                 FROM folders f WHERE f.id = ?1",
                [id],
                |r| {
                    Ok(Folder {
                        id: r.get(0)?,
                        path: r.get(1)?,
                        movie_count: r.get(2)?,
                    })
                },
            )
            .optional()?
            .ok_or_else(|| DbError::NotFound(format!("folder {id}")))
    }

    pub fn folders(&self) -> Result<Vec<Folder>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT f.id, f.path, (SELECT COUNT(*) FROM movies m WHERE m.folder_id = f.id)
             FROM folders f ORDER BY f.path",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Folder {
                id: r.get(0)?,
                path: r.get(1)?,
                movie_count: r.get(2)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Removes a folder and its movies from the library (files on disk stay).
    pub fn remove_folder(&self, id: i64) -> Result<()> {
        self.conn()
            .execute("DELETE FROM folders WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Brings the folder's movies in line with a scan: adds new files, updates sizes, and
    /// flags files that are gone as missing (their details are kept in case they come back).
    pub fn sync_folder(&self, folder_id: i64, files: &[ScannedFile]) -> Result<SyncReport> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let mut report = SyncReport::default();
        let added_at = now();
        {
            let mut find = tx.prepare("SELECT size, missing FROM movies WHERE path = ?1")?;
            let mut insert = tx.prepare(
                "INSERT INTO movies (folder_id, path, file_name, extension, size, title, year, added_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            )?;
            let mut update = tx.prepare(
                "UPDATE movies SET folder_id = ?1, file_name = ?2, extension = ?3, size = ?4,
                 missing = 0 WHERE path = ?5",
            )?;
            for f in files {
                let size = i64::try_from(f.size).unwrap_or(i64::MAX);
                let existing: Option<(i64, bool)> = find
                    .query_row([&f.path], |r| Ok((r.get(0)?, r.get(1)?)))
                    .optional()?;
                match existing {
                    None => {
                        insert.execute(params![
                            folder_id,
                            f.path,
                            f.file_name,
                            f.extension,
                            size,
                            f.title,
                            f.year,
                            added_at
                        ])?;
                        report.added += 1;
                    }
                    Some((old_size, missing)) => {
                        update.execute(params![
                            folder_id,
                            f.file_name,
                            f.extension,
                            size,
                            f.path
                        ])?;
                        if old_size != size || missing {
                            report.updated += 1;
                        }
                    }
                }
            }

            let seen: HashSet<&str> = files.iter().map(|f| f.path.as_str()).collect();
            let mut present =
                tx.prepare("SELECT id, path FROM movies WHERE folder_id = ?1 AND missing = 0")?;
            let gone: Vec<i64> = present
                .query_map([folder_id], |r| {
                    Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
                })?
                .filter_map(std::result::Result::ok)
                .filter(|(_, path)| !seen.contains(path.as_str()))
                .map(|(id, _)| id)
                .collect();
            let mut mark = tx.prepare("UPDATE movies SET missing = 1 WHERE id = ?1")?;
            for id in &gone {
                mark.execute([id])?;
            }
            report.missing = gone.len();
        }
        tx.commit()?;
        Ok(report)
    }

    /// Movies, sorted by title. `search` matches title, file name, genres and comment
    /// (case-insensitive for ASCII).
    pub fn movies(&self, search: Option<&str>) -> Result<Vec<Movie>> {
        let conn = self.conn();
        let pattern = search.map(str::trim).filter(|s| !s.is_empty()).map(|s| {
            format!(
                "%{}%",
                s.replace('\\', "\\\\")
                    .replace('%', "\\%")
                    .replace('_', "\\_")
            )
        });
        let sql = format!(
            "SELECT {MOVIE_COLUMNS} FROM movies
             WHERE ?1 IS NULL OR title LIKE ?1 ESCAPE '\\' OR file_name LIKE ?1 ESCAPE '\\'
                OR genres LIKE ?1 ESCAPE '\\' OR comment LIKE ?1 ESCAPE '\\'
             ORDER BY title COLLATE NOCASE, path"
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([pattern], movie_from_row)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn movie(&self, id: i64) -> Result<Movie> {
        self.conn()
            .query_row(
                &format!("SELECT {MOVIE_COLUMNS} FROM movies WHERE id = ?1"),
                [id],
                movie_from_row,
            )
            .optional()?
            .ok_or_else(|| DbError::NotFound(format!("movie {id}")))
    }

    pub fn movie_by_path(&self, path: &str) -> Result<Option<Movie>> {
        Ok(self
            .conn()
            .query_row(
                &format!("SELECT {MOVIE_COLUMNS} FROM movies WHERE path = ?1"),
                [path],
                movie_from_row,
            )
            .optional()?)
    }

    /// Records a new picture for a movie (or none) and returns the movie. Each call gets a new
    /// version. Clearing the picture also clears an earlier failure, so a frame is tried again.
    pub fn set_poster(&self, id: i64, kind: Option<PosterKind>) -> Result<Movie> {
        let changed = self.conn().execute(
            "UPDATE movies SET poster = ?1, poster_version = poster_version + 1, poster_failed = 0
             WHERE id = ?2",
            params![kind.map(PosterKind::as_str), id],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound(format!("movie {id}")));
        }
        self.movie(id)
    }

    /// Notes that no frame could be taken from this file, so it is not tried again on its own.
    pub fn set_poster_failed(&self, id: i64) -> Result<()> {
        self.conn()
            .execute("UPDATE movies SET poster_failed = 1 WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Movies that still need a frame: no picture, file present, no failed attempt. Newest
    /// first, then by title, so what was just added shows up first.
    pub fn movies_without_poster(&self, limit: usize) -> Result<Vec<(i64, String)>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, path FROM movies WHERE poster IS NULL AND poster_failed = 0 AND missing = 0
             ORDER BY added_at DESC, title COLLATE NOCASE LIMIT ?1",
        )?;
        let rows = stmt.query_map([i64::try_from(limit).unwrap_or(i64::MAX)], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Ids of all movies, to find picture files that no movie owns any more.
    pub fn movie_ids(&self) -> Result<HashSet<i64>> {
        let conn = self.conn();
        let mut stmt = conn.prepare("SELECT id FROM movies")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Details the user set for series (several episodes shown as one card).
    pub fn series(&self) -> Result<Vec<SeriesDetails>> {
        let conn = self.conn();
        let mut stmt = conn
            .prepare("SELECT key, title, year, rating, genres, comment FROM series ORDER BY key")?;
        let rows = stmt.query_map([], |r| {
            let genres: String = r.get(4)?;
            Ok(SeriesDetails {
                key: r.get(0)?,
                details: MovieDetails {
                    title: r.get(1)?,
                    year: r.get(2)?,
                    rating: r.get(3)?,
                    genres: serde_json::from_str(&genres).unwrap_or_default(),
                    comment: r.get(5)?,
                },
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Saves a series' details (same rules as for a movie).
    pub fn update_series(&self, key: &str, details: &MovieDetails) -> Result<SeriesDetails> {
        let key = key.trim();
        if key.is_empty() {
            return Err(DbError::NotFound("series without a key".into()));
        }
        let genres: Vec<&str> = details
            .genres
            .iter()
            .map(|g| g.trim())
            .filter(|g| !g.is_empty())
            .collect();
        let rating = details.rating.filter(|r| (1..=10).contains(r));
        self.conn().execute(
            "INSERT INTO series (key, title, year, rating, genres, comment)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(key) DO UPDATE SET title = excluded.title, year = excluded.year,
               rating = excluded.rating, genres = excluded.genres, comment = excluded.comment",
            params![
                key,
                details.title.trim(),
                details.year,
                rating,
                serde_json::to_string(&genres).unwrap_or_else(|_| "[]".into()),
                details.comment
            ],
        )?;
        Ok(SeriesDetails {
            key: key.to_string(),
            details: MovieDetails {
                title: details.title.trim().to_string(),
                year: details.year,
                rating,
                genres: genres.into_iter().map(String::from).collect(),
                comment: details.comment.clone(),
            },
        })
    }

    /// Saves the user-edited fields. Empty genres are dropped, a rating outside 1–10 is cleared.
    pub fn update_movie(&self, id: i64, details: &MovieDetails) -> Result<Movie> {
        let genres: Vec<&str> = details
            .genres
            .iter()
            .map(|g| g.trim())
            .filter(|g| !g.is_empty())
            .collect();
        let rating = details.rating.filter(|r| (1..=10).contains(r));
        let changed = self.conn().execute(
            "UPDATE movies SET title = ?1, year = ?2, rating = ?3, genres = ?4, comment = ?5
             WHERE id = ?6",
            params![
                details.title.trim(),
                details.year,
                rating,
                serde_json::to_string(&genres).unwrap_or_else(|_| "[]".into()),
                details.comment,
                id
            ],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound(format!("movie {id}")));
        }
        self.movie(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str, size: u64) -> ScannedFile {
        let name = path.rsplit('/').next().unwrap().to_string();
        ScannedFile {
            path: path.into(),
            extension: name.rsplit('.').next().unwrap().into(),
            title: name.clone(),
            file_name: name,
            size,
            year: None,
        }
    }

    #[test]
    fn pictures_are_versioned_and_failures_are_remembered() {
        let db = Db::open_in_memory().unwrap();
        let f = db.add_folder("/films").unwrap();
        db.sync_folder(f.id, &[file("/films/a.mkv", 1), file("/films/b.mkv", 2)])
            .unwrap();
        let a = db.movie_by_path("/films/a.mkv").unwrap().unwrap();
        let b = db.movie_by_path("/films/b.mkv").unwrap().unwrap();
        assert_eq!(a.poster, None);
        assert_eq!(db.movies_without_poster(10).unwrap().len(), 2);

        let a1 = db.set_poster(a.id, Some(PosterKind::Frame)).unwrap();
        let a2 = db.set_poster(a.id, Some(PosterKind::Custom)).unwrap();
        assert_eq!(a2.poster.unwrap().kind, PosterKind::Custom);
        assert!(a2.poster.unwrap().version > a1.poster.unwrap().version);
        db.set_poster_failed(b.id).unwrap();
        assert!(db.movies_without_poster(10).unwrap().is_empty());

        // A rescan keeps the picture.
        db.sync_folder(f.id, &[file("/films/a.mkv", 1), file("/films/b.mkv", 2)])
            .unwrap();
        assert_eq!(db.movie(a.id).unwrap().poster, a2.poster);

        // Clearing it makes the movie wait for a frame again, a failed one included.
        db.set_poster(a.id, None).unwrap();
        db.set_poster(b.id, None).unwrap();
        let ids: Vec<i64> = db
            .movies_without_poster(10)
            .unwrap()
            .into_iter()
            .map(|(id, _)| id)
            .collect();
        assert_eq!(ids.len(), 2);
        assert_eq!(db.movie_ids().unwrap().len(), 2);
    }

    #[test]
    fn series_details_are_saved_by_key() {
        let db = Db::open_in_memory().unwrap();
        assert!(db.series().unwrap().is_empty());
        let d = MovieDetails {
            title: " Шоу ".into(),
            year: Some(2010),
            rating: Some(11),
            genres: vec!["драма".into(), " ".into()],
            comment: "c".into(),
        };
        let s = db.update_series("d:/tv|шоу", &d).unwrap();
        assert_eq!(s.details.title, "Шоу");
        assert_eq!(s.details.rating, None);
        assert_eq!(s.details.genres, ["драма"]);
        let again = db
            .update_series(
                "d:/tv|шоу",
                &MovieDetails {
                    rating: Some(8),
                    ..d
                },
            )
            .unwrap();
        assert_eq!(again.details.rating, Some(8));
        assert_eq!(db.series().unwrap(), [again]);
        assert!(
            db.update_series(
                " ",
                &MovieDetails {
                    title: "x".into(),
                    year: None,
                    rating: None,
                    genres: vec![],
                    comment: String::new(),
                }
            )
            .is_err()
        );
    }

    #[test]
    fn adding_a_folder_twice_returns_the_same_folder() {
        let db = Db::open_in_memory().unwrap();
        let a = db.add_folder("/films").unwrap();
        let b = db.add_folder("/films").unwrap();
        assert_eq!(a.id, b.id);
        assert_eq!(db.folders().unwrap().len(), 1);
    }

    #[test]
    fn sync_adds_updates_and_flags_missing() {
        let db = Db::open_in_memory().unwrap();
        let f = db.add_folder("/films").unwrap();

        let r = db
            .sync_folder(f.id, &[file("/films/a.mkv", 10), file("/films/b.mp4", 20)])
            .unwrap();
        assert_eq!(
            r,
            SyncReport {
                added: 2,
                updated: 0,
                missing: 0
            }
        );
        assert_eq!(db.folder(f.id).unwrap().movie_count, 2);

        // b grew, a is gone, c is new
        let r = db
            .sync_folder(f.id, &[file("/films/b.mp4", 25), file("/films/c.avi", 5)])
            .unwrap();
        assert_eq!(
            r,
            SyncReport {
                added: 1,
                updated: 1,
                missing: 1
            }
        );
        let a = db.movie_by_path("/films/a.mkv").unwrap().unwrap();
        assert!(a.missing);

        // a is back
        let r = db.sync_folder(f.id, &[file("/films/a.mkv", 10)]).unwrap();
        assert_eq!(r.updated, 1);
        assert!(!db.movie_by_path("/films/a.mkv").unwrap().unwrap().missing);
    }

    #[test]
    fn edits_survive_a_rescan() {
        let db = Db::open_in_memory().unwrap();
        let f = db.add_folder("/films").unwrap();
        db.sync_folder(f.id, &[file("/films/a.mkv", 10)]).unwrap();
        let id = db.movies(None).unwrap()[0].id;
        let details = MovieDetails {
            title: "  Alien ".into(),
            year: Some(1979),
            rating: Some(9),
            genres: vec!["Sci-Fi".into(), " ".into(), "Horror".into()],
            comment: "classic".into(),
        };
        let m = db.update_movie(id, &details).unwrap();
        assert_eq!(m.title, "Alien");
        assert_eq!(m.genres, ["Sci-Fi", "Horror"]);

        db.sync_folder(f.id, &[file("/films/a.mkv", 11)]).unwrap();
        let m = db.movie(id).unwrap();
        assert_eq!((m.title.as_str(), m.rating, m.size), ("Alien", Some(9), 11));
    }

    #[test]
    fn invalid_rating_is_cleared() {
        let db = Db::open_in_memory().unwrap();
        let f = db.add_folder("/films").unwrap();
        db.sync_folder(f.id, &[file("/films/a.mkv", 1)]).unwrap();
        let id = db.movies(None).unwrap()[0].id;
        let mut d = MovieDetails {
            title: "A".into(),
            year: None,
            rating: Some(11),
            genres: vec![],
            comment: String::new(),
        };
        assert_eq!(db.update_movie(id, &d).unwrap().rating, None);
        d.rating = Some(0);
        assert_eq!(db.update_movie(id, &d).unwrap().rating, None);
    }

    #[test]
    fn search_matches_title_genre_and_escapes_wildcards() {
        let db = Db::open_in_memory().unwrap();
        let f = db.add_folder("/films").unwrap();
        db.sync_folder(
            f.id,
            &[file("/films/a.mkv", 1), file("/films/100%_b.mkv", 1)],
        )
        .unwrap();
        let a = db.movie_by_path("/films/a.mkv").unwrap().unwrap();
        db.update_movie(
            a.id,
            &MovieDetails {
                title: "Alien".into(),
                year: None,
                rating: None,
                genres: vec!["Horror".into()],
                comment: String::new(),
            },
        )
        .unwrap();
        assert_eq!(db.movies(Some("ALIEN")).unwrap().len(), 1);
        assert_eq!(db.movies(Some("horror")).unwrap().len(), 1);
        assert_eq!(db.movies(Some("%")).unwrap().len(), 1);
        assert_eq!(db.movies(Some("  ")).unwrap().len(), 2);
    }

    #[test]
    fn removing_a_folder_removes_its_movies() {
        let db = Db::open_in_memory().unwrap();
        let f = db.add_folder("/films").unwrap();
        db.sync_folder(f.id, &[file("/films/a.mkv", 1)]).unwrap();
        db.remove_folder(f.id).unwrap();
        assert!(db.movies(None).unwrap().is_empty());
    }

    #[test]
    fn missing_movie_is_reported() {
        let db = Db::open_in_memory().unwrap();
        assert!(matches!(db.movie(42), Err(DbError::NotFound(_))));
    }
}
