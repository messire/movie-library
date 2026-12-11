//! Where movie pictures live and who makes them: one file per movie in the app's data folder,
//! and a background worker that takes frames for movies that have none yet.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::time::Duration;

use ml_db::{Db, Movie, PosterKind};
use serde::{Deserialize, Serialize};

use crate::pictures::{PictureError, find_ffmpeg, import_image, take_frame};

const KEY_AUTO: &str = "pictures.autoFrames";
const KEY_FFMPEG: &str = "pictures.ffmpegPath";

/// Picture settings the user changes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PictureSettings {
    /// Take a frame for every movie without a picture, in the background.
    pub auto_frames: bool,
    /// ffmpeg to use; empty means "find it".
    pub ffmpeg_path: String,
}

/// Settings plus what the app found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PictureStatus {
    #[serde(flatten)]
    pub settings: PictureSettings,
    /// The ffmpeg that is used, if any was found.
    pub ffmpeg: Option<String>,
    /// Movies still waiting for a frame.
    pub pending: usize,
}

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error(transparent)]
    Picture(#[from] PictureError),
    #[error(transparent)]
    Db(#[from] ml_db::DbError),
    #[error("у фильма нет файла на диске")]
    Missing,
}

type OnChange = Arc<dyn Fn(Movie) + Send + Sync>;

struct Inner {
    db: Arc<Db>,
    dir: PathBuf,
    /// Held while a picture file and its database record change together.
    write: Mutex<()>,
    wake: Mutex<bool>,
    cv: Condvar,
    stop: AtomicBool,
    on_change: Mutex<Option<OnChange>>,
}

/// Movie pictures: files in `dir`, named by movie id.
#[derive(Clone)]
pub struct Pictures {
    inner: Arc<Inner>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Pictures {
    /// Opens the picture folder (creating it), removes leftovers, and starts the worker.
    pub fn start(db: Arc<Db>, dir: PathBuf) -> std::io::Result<Self> {
        std::fs::create_dir_all(&dir)?;
        let p = Self {
            inner: Arc::new(Inner {
                db,
                dir,
                write: Mutex::new(()),
                wake: Mutex::new(true),
                cv: Condvar::new(),
                stop: AtomicBool::new(false),
                on_change: Mutex::new(None),
            }),
        };
        // Nothing is being written yet: unfinished writes of an earlier run go too.
        p.remove_unowned(true);
        let worker = p.clone();
        std::thread::Builder::new()
            .name("movie-frames".into())
            .spawn(move || worker.work())?;
        Ok(p)
    }

    /// Called with the movie whenever its picture changes.
    pub fn set_on_change(&self, f: OnChange) {
        *lock(&self.inner.on_change) = Some(f);
    }

    /// The picture file of a movie (it may not exist).
    #[must_use]
    pub fn file(&self, id: i64) -> PathBuf {
        self.inner.dir.join(format!("{id}.img"))
    }

    /// Tells the worker to look for movies without a picture (after a scan, a settings change).
    pub fn wake(&self) {
        *lock(&self.inner.wake) = true;
        self.inner.cv.notify_all();
    }

    /// Stops the worker after the frame it is taking.
    pub fn stop(&self) {
        self.inner.stop.store(true, Ordering::SeqCst);
        self.wake();
    }

    pub fn settings(&self) -> PictureSettings {
        let db = &self.inner.db;
        PictureSettings {
            auto_frames: db.setting(KEY_AUTO).ok().flatten().as_deref() != Some("0"),
            ffmpeg_path: db.setting(KEY_FFMPEG).ok().flatten().unwrap_or_default(),
        }
    }

    pub fn set_settings(&self, s: &PictureSettings) -> Result<PictureStatus, StoreError> {
        let db = &self.inner.db;
        db.set_setting(KEY_AUTO, if s.auto_frames { "1" } else { "0" })?;
        db.set_setting(KEY_FFMPEG, s.ffmpeg_path.trim())?;
        self.wake();
        self.status()
    }

    fn ffmpeg(&self) -> Option<PathBuf> {
        let path = self.settings().ffmpeg_path;
        find_ffmpeg((!path.is_empty()).then(|| Path::new(&path)))
    }

    pub fn status(&self) -> Result<PictureStatus, StoreError> {
        Ok(PictureStatus {
            settings: self.settings(),
            ffmpeg: self.ffmpeg().map(|p| p.display().to_string()),
            pending: self.inner.db.movies_without_poster(usize::MAX)?.len(),
        })
    }

    fn changed(&self, movie: &Movie) {
        let f = lock(&self.inner.on_change).clone();
        if let Some(f) = f {
            f(movie.clone());
        }
    }

    /// Puts a finished picture file in place and records it, in one step. `only_if_none`: the
    /// worker never replaces a picture the user set while its frame was being taken.
    fn install(
        &self,
        id: i64,
        tmp: &Path,
        kind: PosterKind,
        only_if_none: bool,
    ) -> Result<Option<Movie>, StoreError> {
        let _w = lock(&self.inner.write);
        let current = self.inner.db.movie(id);
        let skip = match &current {
            Ok(m) => only_if_none && m.poster.is_some(),
            Err(_) => true,
        };
        if skip {
            let _ = std::fs::remove_file(tmp);
            current?;
            return Ok(None);
        }
        std::fs::rename(tmp, self.file(id)).map_err(PictureError::Io)?;
        let movie = self.inner.db.set_poster(id, Some(kind))?;
        Ok(Some(movie))
    }

    fn temp(&self, id: i64) -> PathBuf {
        self.inner
            .dir
            .join(format!("{id}.{:08x}.new", fastrand::u32(..)))
    }

    /// Takes a new random frame for a movie now (the user asked for another one).
    pub fn new_frame(&self, id: i64) -> Result<Movie, StoreError> {
        let movie = self.inner.db.movie(id)?;
        if movie.missing {
            return Err(StoreError::Missing);
        }
        let ffmpeg = self.ffmpeg().ok_or(PictureError::NoFfmpeg)?;
        let tmp = self.temp(id);
        take_frame(&ffmpeg, Path::new(&movie.path), &tmp)?;
        let movie = self
            .install(id, &tmp, PosterKind::Frame, false)?
            .ok_or_else(|| ml_db::DbError::NotFound(format!("movie {id}")))?;
        self.changed(&movie);
        Ok(movie)
    }

    /// Uses an image the user picked as the movie's picture.
    pub fn set_custom(&self, id: i64, image: &Path) -> Result<Movie, StoreError> {
        self.inner.db.movie(id)?;
        let tmp = self.temp(id);
        import_image(image, &tmp)?;
        let movie = self
            .install(id, &tmp, PosterKind::Custom, false)?
            .ok_or_else(|| ml_db::DbError::NotFound(format!("movie {id}")))?;
        self.changed(&movie);
        Ok(movie)
    }

    /// Drops the movie's picture; with automatic frames on, a new frame follows.
    pub fn reset(&self, id: i64) -> Result<Movie, StoreError> {
        let movie = {
            let _w = lock(&self.inner.write);
            let movie = self.inner.db.set_poster(id, None)?;
            let _ = std::fs::remove_file(self.file(id));
            movie
        };
        self.changed(&movie);
        self.wake();
        Ok(movie)
    }

    /// Removes pictures no movie owns any more (after a folder is removed).
    /// Temporary files are left alone: a frame may be being written right now.
    pub fn clean_up(&self) {
        self.remove_unowned(false);
    }

    /// Removes `<id>.img` files of unknown movies and, with `unfinished`,
    /// every other file (temporary files of an interrupted run).
    fn remove_unowned(&self, unfinished: bool) {
        let Ok(ids) = self.inner.db.movie_ids() else {
            return;
        };
        let Ok(entries) = std::fs::read_dir(&self.inner.dir) else {
            return;
        };
        let _w = lock(&self.inner.write);
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let remove = match name.strip_suffix(".img").map(str::parse::<i64>) {
                Some(Ok(id)) => !ids.contains(&id),
                _ => unfinished,
            };
            if remove {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }

    fn work(&self) {
        loop {
            {
                let mut wake = lock(&self.inner.wake);
                while !*wake && !self.inner.stop.load(Ordering::SeqCst) {
                    wake = self
                        .inner
                        .cv
                        .wait(wake)
                        .unwrap_or_else(PoisonError::into_inner);
                }
                *wake = false;
            }
            if self.inner.stop.load(Ordering::SeqCst) {
                return;
            }
            self.take_pending_frames();
        }
    }

    /// Takes frames until no movie is waiting, automatic frames are turned off, or ffmpeg is
    /// gone.
    fn take_pending_frames(&self) {
        loop {
            if self.inner.stop.load(Ordering::SeqCst) || !self.settings().auto_frames {
                return;
            }
            let Some(ffmpeg) = self.ffmpeg() else {
                return;
            };
            let Ok(batch) = self.inner.db.movies_without_poster(16) else {
                return;
            };
            if batch.is_empty() {
                return;
            }
            for (id, path) in batch {
                if self.inner.stop.load(Ordering::SeqCst) {
                    return;
                }
                let tmp = self.temp(id);
                match take_frame(&ffmpeg, Path::new(&path), &tmp) {
                    Ok(()) => {
                        if let Ok(Some(movie)) = self.install(id, &tmp, PosterKind::Frame, true) {
                            self.changed(&movie);
                        }
                    }
                    Err(PictureError::Spawn(e)) => {
                        // ffmpeg itself does not run: try again after the next wake, not
                        // once per movie.
                        eprintln!("ffmpeg does not start: {e}");
                        return;
                    }
                    Err(e) => {
                        eprintln!("no frame from {path}: {e}");
                        let _ = self.inner.db.set_poster_failed(id);
                    }
                }
                // Leave the disk to the user's own work between frames.
                std::thread::sleep(Duration::from_millis(50));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;

    use ml_db::ScannedFile;

    use super::*;

    fn library(dir: &Path, names: &[&str]) -> Arc<Db> {
        let db = Arc::new(Db::open_in_memory().unwrap());
        let folder = db.add_folder(&dir.display().to_string()).unwrap();
        let files: Vec<ScannedFile> = names
            .iter()
            .map(|n| ScannedFile {
                path: dir.join(n).display().to_string(),
                file_name: (*n).into(),
                extension: "mp4".into(),
                size: 1,
                title: (*n).into(),
                year: None,
            })
            .collect();
        db.sync_folder(folder.id, &files).unwrap();
        db
    }

    fn id_of(db: &Db, dir: &Path, name: &str) -> i64 {
        db.movie_by_path(&dir.join(name).display().to_string())
            .unwrap()
            .unwrap()
            .id
    }

    #[test]
    fn custom_pictures_reset_and_clean_up() {
        let media = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let db = library(media.path(), &["a.mp4"]);
        db.set_setting(KEY_AUTO, "0").unwrap();
        let a = id_of(&db, media.path(), "a.mp4");
        let p = Pictures::start(db.clone(), data.path().join("pictures")).unwrap();
        let (tx, rx) = mpsc::channel();
        p.set_on_change(Arc::new(move |m| tx.send(m).unwrap()));

        let png = media.path().join("cover.png");
        std::fs::write(&png, b"\x89PNG\r\n\x1a\nimage").unwrap();
        let m = p.set_custom(a, &png).unwrap();
        assert_eq!(m.poster.unwrap().kind, PosterKind::Custom);
        assert_eq!(rx.recv().unwrap().id, a);
        assert_eq!(std::fs::read(p.file(a)).unwrap(), b"\x89PNG\r\n\x1a\nimage");

        let not_image = media.path().join("x.txt");
        std::fs::write(&not_image, b"text").unwrap();
        assert!(p.set_custom(a, &not_image).is_err());
        assert_eq!(db.movie(a).unwrap().poster, m.poster);

        // Files nobody owns go; the movie's own stays.
        std::fs::write(data.path().join("pictures").join("999.img"), b"x").unwrap();
        // A write in progress is not touched at run time, only at the next start.
        std::fs::write(data.path().join("pictures").join("5.1234.new"), b"x").unwrap();
        let names = || {
            let mut n: Vec<String> = std::fs::read_dir(data.path().join("pictures"))
                .unwrap()
                .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                .collect();
            n.sort();
            n
        };
        p.clean_up();
        assert_eq!(names(), [format!("{a}.img"), "5.1234.new".to_string()]);
        p.remove_unowned(true);
        assert_eq!(names(), [format!("{a}.img")]);

        let m = p.reset(a).unwrap();
        assert_eq!(m.poster, None);
        assert!(!p.file(a).exists());
        p.stop();
    }

    #[test]
    fn settings_round_trip() {
        let media = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let db = library(media.path(), &[]);
        let p = Pictures::start(db, data.path().to_path_buf()).unwrap();
        assert!(p.settings().auto_frames);
        let s = p
            .set_settings(&PictureSettings {
                auto_frames: false,
                ffmpeg_path: format!(" {} ", media.path().join("none").display()),
            })
            .unwrap();
        assert!(!s.settings.auto_frames);
        assert_eq!(s.ffmpeg, None);
        assert_eq!(
            p.settings().ffmpeg_path,
            media.path().join("none").display().to_string()
        );
        p.stop();
    }

    /// The worker takes frames on its own when ffmpeg is installed (skipped otherwise), and
    /// a picture the user set meanwhile is not replaced.
    #[test]
    fn the_worker_takes_frames() {
        let Some(ffmpeg) = find_ffmpeg(None) else {
            eprintln!("skipped: no ffmpeg");
            return;
        };
        let media = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        for name in ["a.mp4", "b.mp4"] {
            let out = std::process::Command::new(&ffmpeg)
                .args(["-nostdin", "-loglevel", "error", "-f", "lavfi", "-i"])
                .arg("testsrc=duration=3:size=160x120:rate=10")
                .args(["-pix_fmt", "yuv420p", "-y"])
                .arg(media.path().join(name))
                .status()
                .unwrap();
            assert!(out.success());
        }
        std::fs::write(media.path().join("broken.mp4"), b"not a video").unwrap();
        let db = library(media.path(), &["a.mp4", "b.mp4", "broken.mp4"]);
        let p = Pictures::start(db.clone(), data.path().to_path_buf()).unwrap();
        let (tx, rx) = mpsc::channel();
        p.set_on_change(Arc::new(move |m| tx.send(m).unwrap()));
        p.wake();
        let mut got = Vec::new();
        while got.len() < 2 {
            let m = rx.recv_timeout(Duration::from_secs(60)).expect("frames");
            assert_eq!(m.poster.unwrap().kind, PosterKind::Frame);
            got.push(m.id);
        }
        // The broken file is not tried again and again.
        for _ in 0..100 {
            if db.movies_without_poster(10).unwrap().is_empty() {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(db.movies_without_poster(10).unwrap().is_empty());
        let broken = id_of(&db, media.path(), "broken.mp4");
        assert_eq!(db.movie(broken).unwrap().poster, None);

        let a = id_of(&db, media.path(), "a.mp4");
        let first = db.movie(a).unwrap().poster.unwrap();
        let again = p.new_frame(a).unwrap().poster.unwrap();
        assert!(again.version > first.version);
        // The worker does not overwrite a picture that is already there.
        let tmp = p.temp(a);
        std::fs::write(&tmp, b"x").unwrap();
        assert!(
            p.install(a, &tmp, PosterKind::Frame, true)
                .unwrap()
                .is_none()
        );
        assert!(!tmp.exists());
        p.stop();
    }
}
