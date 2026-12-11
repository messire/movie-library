//! The movie library: video file model, folder scanner, title guessing, and syncing scans
//! into the database.

mod model;
mod pictures;
mod scanner;
mod size;
mod store;
mod sync;
mod title;

pub use model::VideoFile;
pub use pictures::{
    MAX_IMAGE_BYTES, PictureError, find_ffmpeg, frame_time, image_type, import_image,
    parse_duration, take_frame, video_duration,
};
pub use scanner::{ScanError, VIDEO_EXTENSIONS, is_video_file, scan_folder};
pub use size::format_size;
pub use store::{PictureSettings, PictureStatus, Pictures, StoreError};
pub use sync::{LibraryError, add_folder, import_download, sync_all, sync_folder};
pub use title::guess_title;
