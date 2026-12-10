//! HTTP download engine.
//!
//! Planned design (stage 3):
//! * the first request is `GET` with `Range: bytes=0-`: a `206` proves range support and gives
//!   the size, and its body keeps streaming as the first segment;
//! * several connections, each on its own range; an idle connection takes the second half of the
//!   largest remaining range, so every connection stays busy until the end;
//! * data is written straight into the final file at its offset (positioned writes), the file
//!   is renamed from its temporary name once complete;
//! * resume from a persisted segment list, checked with `If-Range` (ETag / Last-Modified);
//! * retries with exponential backoff and jitter, live speed limits.
