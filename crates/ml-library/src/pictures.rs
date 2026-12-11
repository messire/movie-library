//! Movie pictures: a frame taken from the film with ffmpeg, or an image the user picks.
//!
//! ffmpeg is not shipped with the app: it is found on `PATH` (or where winget puts its links on
//! Windows), or at a path from the settings. Without it movies keep the theme's placeholder.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// The largest image accepted as a custom picture.
pub const MAX_IMAGE_BYTES: u64 = 25 * 1024 * 1024;

/// How long one ffmpeg run may take before it is stopped (a damaged file, a network drive).
const FFMPEG_TIMEOUT: Duration = Duration::from_secs(60);

/// Width of saved frames, in pixels (smaller sources keep their width).
const FRAME_WIDTH: u32 = 640;

#[derive(Debug, thiserror::Error)]
pub enum PictureError {
    #[error(
        "ffmpeg не найден: установите его (например, `winget install ffmpeg`) или укажите путь в настройках"
    )]
    NoFfmpeg,
    #[error("не удалось запустить ffmpeg: {0}")]
    Spawn(std::io::Error),
    #[error("ffmpeg не ответил за {} с", FFMPEG_TIMEOUT.as_secs())]
    Timeout,
    #[error("ffmpeg не смог взять кадр: {0}")]
    Ffmpeg(String),
    #[error("это не изображение (поддерживаются JPEG, PNG, WebP, GIF, BMP)")]
    NotAnImage,
    #[error("изображение больше {} МБ", MAX_IMAGE_BYTES / 1024 / 1024)]
    TooLarge,
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

#[cfg(windows)]
const FFMPEG_EXE: &str = "ffmpeg.exe";
#[cfg(not(windows))]
const FFMPEG_EXE: &str = "ffmpeg";

/// Finds ffmpeg: the configured path first (the program itself or its folder), then `PATH`,
/// then where winget installs command-line links on Windows (an app started before the
/// install does not see the new `PATH`).
#[must_use]
pub fn find_ffmpeg(configured: Option<&Path>) -> Option<PathBuf> {
    if let Some(p) = configured.filter(|p| !p.as_os_str().is_empty()) {
        let candidate = if p.is_dir() {
            p.join(FFMPEG_EXE)
        } else {
            p.to_path_buf()
        };
        return candidate.is_file().then_some(candidate);
    }
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    if cfg!(windows)
        && let Some(local) = std::env::var_os("LOCALAPPDATA")
    {
        dirs.push(
            PathBuf::from(local)
                .join("Microsoft")
                .join("WinGet")
                .join("Links"),
        );
    }
    dirs.into_iter()
        .map(|d| d.join(FFMPEG_EXE))
        .find(|p| p.is_file())
}

fn command(program: &Path) -> Command {
    let mut c = Command::new(program);
    c.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console window flashing up for every frame.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        c.creation_flags(CREATE_NO_WINDOW);
    }
    c
}

/// Runs a command to the end (or kills it after the timeout); returns its stderr.
fn run(mut c: Command) -> Result<(bool, String), PictureError> {
    let mut child = c.spawn().map_err(PictureError::Spawn)?;
    let mut stderr = child.stderr.take();
    // Read stderr on a thread so a chatty ffmpeg never blocks on a full pipe.
    let reader = std::thread::spawn(move || {
        let mut s = String::new();
        if let Some(e) = stderr.as_mut() {
            let _ = e.take(64 * 1024).read_to_string(&mut s);
        }
        s
    });
    let start = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if start.elapsed() > FFMPEG_TIMEOUT {
            let _ = child.kill();
            let _ = child.wait();
            return Err(PictureError::Timeout);
        }
        std::thread::sleep(Duration::from_millis(25));
    };
    Ok((status.success(), reader.join().unwrap_or_default()))
}

/// Length of a video in seconds, read from ffmpeg's description of the file.
pub fn video_duration(ffmpeg: &Path, video: &Path) -> Result<Option<f64>, PictureError> {
    let mut c = command(ffmpeg);
    c.arg("-hide_banner").arg("-nostdin").arg("-i").arg(video);
    // Without an output ffmpeg exits with an error after printing the description.
    let (_, stderr) = run(c)?;
    Ok(parse_duration(&stderr))
}

/// `Duration: 01:23:45.67` from ffmpeg's output, in seconds.
#[must_use]
pub fn parse_duration(ffmpeg_output: &str) -> Option<f64> {
    let rest = ffmpeg_output.split("Duration:").nth(1)?.trim_start();
    let stamp = rest.split([',', ' ', '\n', '\r']).next()?;
    let mut parts = stamp.split(':');
    let h: f64 = parts.next()?.parse().ok()?;
    let m: f64 = parts.next()?.parse().ok()?;
    let s: f64 = parts.next()?.parse().ok()?;
    let total = h * 3600.0 + m * 60.0 + s;
    (total > 0.0).then_some(total)
}

/// Where to take a frame: a random point in the middle of the film (30–70 %), away from
/// opening titles and end credits. `r` is a random number in `0..1`.
#[must_use]
pub fn frame_time(duration: Option<f64>, r: f64) -> f64 {
    match duration {
        Some(d) if d > 0.0 => d * (0.3 + 0.4 * r.clamp(0.0, 1.0)),
        _ => 0.0,
    }
}

/// Takes a random frame from the middle of `video` and saves it as JPEG at `out`. The file
/// appears only when complete (written next to it, then renamed).
pub fn take_frame(ffmpeg: &Path, video: &Path, out: &Path) -> Result<(), PictureError> {
    let duration = video_duration(ffmpeg, video)?;
    let at = frame_time(duration, fastrand::f64());
    // A name of its own, so two frames for the same movie never write the same file.
    let tmp = out.with_extension(format!("{:08x}.part.jpg", fastrand::u32(..)));
    let mut c = command(ffmpeg);
    c.args(["-hide_banner", "-nostdin", "-loglevel", "error"])
        // Seeking before the input is fast (keyframes), which matters for long films.
        .arg("-ss")
        .arg(format!("{at:.3}"))
        .arg("-i")
        .arg(video)
        .args(["-frames:v", "1", "-an", "-sn", "-vf"])
        .arg(format!("scale='min({FRAME_WIDTH},iw)':-2"))
        .args(["-q:v", "3", "-f", "image2", "-y"])
        .arg(&tmp);
    let (ok, stderr) = run(c)?;
    let written = std::fs::metadata(&tmp)
        .map(|m| m.len() > 0)
        .unwrap_or(false);
    if !ok || !written {
        let _ = std::fs::remove_file(&tmp);
        let message = stderr
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("нет кадра");
        return Err(PictureError::Ffmpeg(message.trim().to_string()));
    }
    std::fs::rename(&tmp, out)?;
    Ok(())
}

/// The MIME type of an image from its first bytes, for the formats the app accepts.
#[must_use]
pub fn image_type(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'B', b'M', ..] => Some("image/bmp"),
        [
            b'R',
            b'I',
            b'F',
            b'F',
            _,
            _,
            _,
            _,
            b'W',
            b'E',
            b'B',
            b'P',
            ..,
        ] => Some("image/webp"),
        _ => None,
    }
}

/// Copies an image the user picked to `out`, after checking that it is an image and not too
/// large.
pub fn import_image(src: &Path, out: &Path) -> Result<(), PictureError> {
    if std::fs::metadata(src)?.len() > MAX_IMAGE_BYTES {
        return Err(PictureError::TooLarge);
    }
    let bytes = std::fs::read(src)?;
    if image_type(&bytes).is_none() {
        return Err(PictureError::NotAnImage);
    }
    let tmp = out.with_extension(format!("{:08x}.part", fastrand::u32(..)));
    std::fs::write(&tmp, &bytes)?;
    std::fs::rename(&tmp, out)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_duration_from_ffmpeg_output() {
        let out = "Input #0, matroska,webm, from 'a.mkv':\n  Metadata:\n    title: X\n  \
                   Duration: 01:42:05.52, start: 0.000000, bitrate: 2245 kb/s\n";
        assert_eq!(parse_duration(out), Some(6125.52));
        assert_eq!(parse_duration("  Duration: N/A, bitrate: N/A"), None);
        assert_eq!(parse_duration("no such file"), None);
    }

    #[test]
    fn frames_come_from_the_middle_of_the_film() {
        assert!((frame_time(Some(1000.0), 0.0) - 300.0).abs() < 1e-9);
        assert!((frame_time(Some(1000.0), 1.0) - 700.0).abs() < 1e-9);
        assert!((frame_time(Some(1000.0), 0.5) - 500.0).abs() < 1e-9);
        assert!(frame_time(None, 0.5).abs() < f64::EPSILON);
    }

    #[test]
    fn recognises_images_by_their_bytes() {
        assert_eq!(image_type(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(image_type(b"\x89PNG\r\n"), Some("image/png"));
        assert_eq!(image_type(b"RIFF\0\0\0\0WEBPVP8 "), Some("image/webp"));
        assert_eq!(image_type(b"GIF89a"), Some("image/gif"));
        assert_eq!(image_type(b"<svg"), None);
        assert_eq!(image_type(b""), None);
    }

    #[test]
    fn imports_only_images() {
        let dir = tempfile::tempdir().unwrap();
        let png = dir.path().join("a.png");
        std::fs::write(&png, b"\x89PNG\r\n\x1a\nrest").unwrap();
        let text = dir.path().join("a.txt");
        std::fs::write(&text, b"hello").unwrap();
        let out = dir.path().join("1.img");
        import_image(&png, &out).unwrap();
        assert_eq!(std::fs::read(&out).unwrap(), b"\x89PNG\r\n\x1a\nrest");
        assert!(matches!(
            import_image(&text, &out),
            Err(PictureError::NotAnImage)
        ));
        // The earlier picture stays.
        assert!(out.exists());
    }

    #[test]
    fn finds_a_configured_ffmpeg_only_where_it_is() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(find_ffmpeg(Some(&dir.path().join("nope"))), None);
        std::fs::write(dir.path().join(FFMPEG_EXE), b"").unwrap();
        assert_eq!(
            find_ffmpeg(Some(dir.path())),
            Some(dir.path().join(FFMPEG_EXE))
        );
    }

    /// Takes a real frame when ffmpeg is installed (skipped otherwise).
    #[test]
    fn takes_a_frame_with_ffmpeg() {
        let Some(ffmpeg) = find_ffmpeg(None) else {
            eprintln!("skipped: no ffmpeg");
            return;
        };
        let dir = tempfile::tempdir().unwrap();
        let video = dir.path().join("test.mp4");
        let mut c = command(&ffmpeg);
        c.args(["-nostdin", "-loglevel", "error", "-f", "lavfi", "-i"])
            .arg("testsrc=duration=4:size=320x240:rate=10")
            .args(["-pix_fmt", "yuv420p", "-y"])
            .arg(&video);
        let (ok, err) = run(c).unwrap();
        assert!(ok, "{err}");
        let d = video_duration(&ffmpeg, &video).unwrap().unwrap();
        assert!((d - 4.0).abs() < 0.5, "{d}");
        let out = dir.path().join("frame.jpg");
        take_frame(&ffmpeg, &video, &out).unwrap();
        let bytes = std::fs::read(&out).unwrap();
        assert_eq!(image_type(&bytes), Some("image/jpeg"));
        let leftovers = std::fs::read_dir(dir.path())
            .unwrap()
            .filter(|e| {
                e.as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .contains("part")
            })
            .count();
        assert_eq!(leftovers, 0);

        let broken = dir.path().join("broken.mkv");
        std::fs::write(&broken, b"not a video").unwrap();
        assert!(take_frame(&ffmpeg, &broken, &dir.path().join("x.jpg")).is_err());
    }
}
