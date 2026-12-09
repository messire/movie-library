/// Words that start the technical tail of a release name, lower-case.
const TAIL_MARKERS: &[&str] = &[
    "2160p", "1080p", "1080i", "720p", "576p", "480p", "4k", "uhd", "hdr", "x264", "x265", "h264",
    "h265", "hevc", "avc", "bluray", "blu-ray", "bdrip", "brrip", "webrip", "web-dl", "webdl",
    "hdrip", "dvdrip", "hdtv", "remux", "proper", "repack", "extended", "unrated",
];

/// Guesses a readable title and the year from a video file name.
///
/// `The.Matrix.1999.1080p.BluRay.x264.mkv` gives `("The Matrix", Some(1999))`.
#[must_use]
pub fn guess_title(file_name: &str) -> (String, Option<i32>) {
    let stem = match file_name.rfind('.') {
        Some(dot) if dot > 0 => &file_name[..dot],
        _ => file_name,
    };
    let spaced: String = stem
        .chars()
        .map(|c| if matches!(c, '.' | '_') { ' ' } else { c })
        .collect();
    let words: Vec<&str> = spaced.split_whitespace().collect();

    let mut title_words = Vec::new();
    let mut year = None;
    for (i, raw) in words.iter().enumerate() {
        let word = raw.trim_matches(|c| matches!(c, '(' | ')' | '[' | ']'));
        // A year counts only after at least one title word ("1917" alone is a title).
        if i > 0
            && year.is_none()
            && let Some(y) = parse_year(word)
        {
            year = Some(y);
            break;
        }
        if TAIL_MARKERS.contains(&word.to_ascii_lowercase().as_str()) {
            break;
        }
        title_words.push(*raw);
    }

    let title = title_words
        .join(" ")
        .trim_end_matches(|c: char| c == '-' || c == '(' || c == '[' || c.is_whitespace())
        .to_string();
    if title.is_empty() {
        (stem.to_string(), year)
    } else {
        (title, year)
    }
}

fn parse_year(word: &str) -> Option<i32> {
    if word.len() != 4 || !word.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let y: i32 = word.parse().ok()?;
    (1900..=2099).contains(&y).then_some(y)
}

#[cfg(test)]
mod tests {
    use super::guess_title;

    #[test]
    fn guesses_titles() {
        let cases = [
            (
                "The.Matrix.1999.1080p.BluRay.x264.mkv",
                "The Matrix",
                Some(1999),
            ),
            ("Alien (1979).mp4", "Alien", Some(1979)),
            ("Brat_2_[2000]_DVDRip.avi", "Brat 2", Some(2000)),
            ("1917.2019.2160p.mkv", "1917", Some(2019)),
            ("1917.mkv", "1917", None),
            ("Home Video.mov", "Home Video", None),
            ("Some.Show.720p.WEB-DL.mkv", "Some Show", None),
            ("Фильм.2021.mkv", "Фильм", Some(2021)),
            (".hidden.mkv", "hidden", None),
        ];
        for (name, title, year) in cases {
            assert_eq!(guess_title(name), (title.to_string(), year), "{name}");
        }
    }
}
