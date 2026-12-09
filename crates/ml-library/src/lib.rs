//! The movie library: video file model, folder scanner, title guessing, and syncing scans
//! into the database.

mod model;
mod scanner;
mod size;
mod sync;
mod title;

pub use model::VideoFile;
pub use scanner::{ScanError, VIDEO_EXTENSIONS, is_video_file, scan_folder};
pub use size::format_size;
pub use sync::{LibraryError, add_folder, import_download, sync_all, sync_folder};
pub use title::guess_title;
