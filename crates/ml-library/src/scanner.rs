use std::path::Path;

use walkdir::WalkDir;

use crate::VideoFile;

/// Extensions treated as video, lower-case, without the dot.
pub const VIDEO_EXTENSIONS: &[&str] = &[
    "3g2", "3gp", "amv", "avi", "f4v", "flv", "m2ts", "m2v", "m4v", "mkv", "mov", "mp4", "mpe",
    "mpeg", "mpg", "mpv", "mts", "ogg", "ogv", "ts", "vob", "webm", "wmv", "yuv",
];

#[derive(Debug, thiserror::Error)]
pub enum ScanError {
    #[error("folder not found: {0}")]
    NotFound(String),
    #[error("not a folder: {0}")]
    NotADirectory(String),
}

/// Whether the path has a video extension (case-insensitive).
#[must_use]
pub fn is_video_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| VIDEO_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

/// Finds video files in `root` and all its subfolders, sorted by path.
///
/// Entries that cannot be read (permissions, broken links) are skipped.
pub fn scan_folder(root: &Path) -> Result<Vec<VideoFile>, ScanError> {
    if !root.exists() {
        return Err(ScanError::NotFound(root.display().to_string()));
    }
    if !root.is_dir() {
        return Err(ScanError::NotADirectory(root.display().to_string()));
    }

    let mut files: Vec<VideoFile> = WalkDir::new(root)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file() && is_video_file(e.path()))
        .filter_map(|e| {
            let size = e.metadata().ok()?.len();
            let path = e.into_path();
            Some(VideoFile {
                file_name: path.file_name()?.to_string_lossy().into_owned(),
                extension: path.extension()?.to_string_lossy().to_ascii_lowercase(),
                size,
                path,
            })
        })
        .collect();
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(files)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn finds_videos_recursively_and_case_insensitively() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("Series").join("S01");
        fs::create_dir_all(&sub).unwrap();
        fs::write(dir.path().join("Movie.MKV"), b"12345").unwrap();
        fs::write(sub.join("e01.mp4"), b"1").unwrap();
        fs::write(dir.path().join("notes.txt"), b"x").unwrap();
        fs::write(dir.path().join("no_extension"), b"x").unwrap();

        let files = scan_folder(dir.path()).unwrap();
        let names: Vec<_> = files.iter().map(|f| f.file_name.as_str()).collect();
        assert_eq!(names, ["Movie.MKV", "e01.mp4"]);
        assert_eq!(files[0].extension, "mkv");
        assert_eq!(files[0].size, 5);
    }

    #[test]
    fn reports_missing_folder() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("nope");
        assert!(matches!(scan_folder(&missing), Err(ScanError::NotFound(_))));
    }

    #[test]
    fn reports_file_instead_of_folder() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.mkv");
        fs::write(&file, b"").unwrap();
        assert!(matches!(
            scan_folder(&file),
            Err(ScanError::NotADirectory(_))
        ));
    }
}
