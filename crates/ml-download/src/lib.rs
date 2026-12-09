//! HTTP(S) download engine.
//!
//! * The first request is `GET` with `Range: bytes=0-`. A `206` proves range support and gives
//!   the size, and its body keeps streaming as the first segment (no extra round trip). A `200`
//!   means no range support: one connection, and a restart from zero if it breaks.
//! * Several connections, each on its own range. A connection that runs out of work takes the
//!   second half of the largest remaining range, so every connection stays busy until the end.
//! * Data goes straight into `<name>.part` at its final offset; once complete the file is
//!   flushed and renamed.
//! * Resume from a saved [`ResumeState`], checked with `If-Range` (ETag or Last-Modified): if the
//!   file changed on the server, the download starts over.
//! * Transient errors are retried with exponential backoff and jitter; a live speed limit is
//!   shared by all connections of a download and, optionally, by all downloads.

mod engine;
mod error;
mod filename;
mod limiter;
mod table;
mod types;

pub use engine::{DownloadHandle, Engine, EngineConfig};
pub use error::DownloadError;
pub use filename::{file_name_from_url, sanitize_file_name};
pub use limiter::RateLimiter;
pub use types::{Completed, DownloadRequest, Progress, ResumeState, SegmentState};
