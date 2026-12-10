//! The movie library: video file model and folder scanner.

mod model;
mod scanner;
mod size;

pub use model::VideoFile;
pub use scanner::{ScanError, VIDEO_EXTENSIONS, is_video_file, scan_folder};
pub use size::format_size;
