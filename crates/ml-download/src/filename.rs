use std::path::{Path, PathBuf};

use percent_encoding::percent_decode_str;

const RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Makes a name safe on Windows, Linux and macOS: no path separators or reserved characters,
/// no trailing dots or spaces, no reserved device names, at most 200 characters.
#[must_use]
pub fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let mut s: String = cleaned
        .trim()
        .trim_end_matches(['.', ' '])
        .chars()
        .take(200)
        .collect();
    let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    if RESERVED.contains(&stem.as_str()) {
        s.insert(0, '_');
    }
    if s.is_empty() || s.chars().all(|c| c == '.') {
        "download".into()
    } else {
        s
    }
}

/// The last path segment of an address, decoded, if it looks like a file name.
#[must_use]
pub fn file_name_from_url(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    let last = parsed.path_segments()?.rev().find(|s| !s.is_empty())?;
    let decoded = percent_decode_str(last).decode_utf8_lossy().into_owned();
    (!decoded.is_empty()).then_some(decoded)
}

/// The file name from a `Content-Disposition` header (`filename*=` wins over `filename=`).
pub(crate) fn file_name_from_disposition(value: &str) -> Option<String> {
    let mut plain = None;
    for part in value.split(';').map(str::trim) {
        let Some((key, val)) = part.split_once('=') else {
            continue;
        };
        let key = key.trim().to_ascii_lowercase();
        let val = val.trim();
        if key == "filename*" {
            // RFC 5987: charset'lang'percent-encoded
            let encoded = val.splitn(3, '\'').nth(2).unwrap_or(val);
            let decoded = percent_decode_str(encoded.trim_matches('"'))
                .decode_utf8_lossy()
                .into_owned();
            if !decoded.is_empty() {
                return Some(decoded);
            }
        } else if key == "filename" {
            let v = val.trim_matches('"').to_string();
            if !v.is_empty() {
                plain = Some(v);
            }
        }
    }
    plain
}

/// A path in `dir` for `name` that is not taken (neither the file nor its `.part`):
/// `movie.mkv`, then `movie (1).mkv`, `movie (2).mkv`, …
pub(crate) fn unique_path(dir: &Path, name: &str, part_suffix: &str) -> PathBuf {
    let taken = |p: &Path| {
        p.exists() || {
            let mut part = p.as_os_str().to_owned();
            part.push(part_suffix);
            Path::new(&part).exists()
        }
    };
    let first = dir.join(name);
    if !taken(&first) {
        return first;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    (1..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !taken(p))
        .expect("an unused name exists")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes() {
        assert_eq!(sanitize_file_name("a/b\\c:d?.mkv"), "a_b_c_d_.mkv");
        assert_eq!(sanitize_file_name("movie. . "), "movie");
        assert_eq!(sanitize_file_name("con.txt"), "_con.txt");
        assert_eq!(sanitize_file_name(".."), "download");
        assert_eq!(sanitize_file_name(""), "download");
    }

    #[test]
    fn names_from_urls() {
        assert_eq!(
            file_name_from_url("https://x.org/files/My%20Movie.mkv?sig=1").as_deref(),
            Some("My Movie.mkv")
        );
        assert_eq!(
            file_name_from_url("https://x.org/a/b/").as_deref(),
            Some("b")
        );
        assert_eq!(file_name_from_url("https://x.org/"), None);
    }

    #[test]
    fn names_from_content_disposition() {
        assert_eq!(
            file_name_from_disposition(r#"attachment; filename="a b.mkv""#).as_deref(),
            Some("a b.mkv")
        );
        assert_eq!(
            file_name_from_disposition(
                "attachment; filename=\"fallback.mkv\"; filename*=UTF-8''%D0%A4%D0%B8%D0%BB%D1%8C%D0%BC.mkv"
            )
            .as_deref(),
            Some("Фильм.mkv")
        );
        assert_eq!(file_name_from_disposition("inline"), None);
    }

    #[test]
    fn picks_unused_paths() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            unique_path(dir.path(), "a.mkv", ".part"),
            dir.path().join("a.mkv")
        );
        std::fs::write(dir.path().join("a.mkv"), b"").unwrap();
        std::fs::write(dir.path().join("a (1).mkv.part"), b"").unwrap();
        assert_eq!(
            unique_path(dir.path(), "a.mkv", ".part"),
            dir.path().join("a (2).mkv")
        );
    }
}
