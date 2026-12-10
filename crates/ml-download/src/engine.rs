use std::io::SeekFrom;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{CONTENT_DISPOSITION, CONTENT_RANGE, ETAG, IF_RANGE, LAST_MODIFIED, RANGE};
use reqwest::{Response, StatusCode};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tokio::runtime::Handle;
use tokio::sync::watch;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;

use crate::filename::{file_name_from_disposition, unique_path};
use crate::table::Table;
use crate::{
    Completed, DownloadError, DownloadRequest, Progress, RateLimiter, ResumeState, SegmentState,
    file_name_from_url, sanitize_file_name,
};

/// Engine settings.
#[derive(Debug, Clone)]
pub struct EngineConfig {
    pub user_agent: String,
    /// Connections per download when the request does not say.
    pub connections: u8,
    /// A range is split only if both halves are at least this big.
    pub min_split: u64,
    pub connect_timeout: Duration,
    /// No data for this long counts as a dropped connection.
    pub read_timeout: Duration,
    /// Failed attempts in a row, without any progress, before a connection gives up.
    pub max_retries: u32,
    /// Appended to the file name while downloading.
    pub part_suffix: String,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            user_agent: concat!("MovieLibrary/", env!("CARGO_PKG_VERSION")).into(),
            connections: 8,
            min_split: 1024 * 1024,
            connect_timeout: Duration::from_secs(15),
            read_timeout: Duration::from_secs(30),
            max_retries: 8,
            part_suffix: ".part".into(),
        }
    }
}

/// Starts downloads. Cheap to clone.
#[derive(Clone)]
pub struct Engine {
    client: reqwest::Client,
    config: Arc<EngineConfig>,
    global: Arc<RateLimiter>,
    rt: Handle,
}

impl Engine {
    /// Downloads run as tasks on `rt`.
    pub fn new(config: EngineConfig, rt: Handle) -> Result<Self, DownloadError> {
        let client = reqwest::Client::builder()
            .user_agent(&config.user_agent)
            .connect_timeout(config.connect_timeout)
            .http1_only()
            .build()?;
        Ok(Self {
            client,
            config: Arc::new(config),
            global: Arc::new(RateLimiter::new(0)),
            rt,
        })
    }

    /// The limit shared by all downloads.
    #[must_use]
    pub fn global_limiter(&self) -> &Arc<RateLimiter> {
        &self.global
    }

    /// Starts a download, or continues one from `resume`.
    #[must_use]
    pub fn start(&self, req: DownloadRequest, resume: Option<ResumeState>) -> DownloadHandle {
        let (tx, rx) = watch::channel(None);
        let shared = Arc::new(Shared {
            table: Mutex::new(None),
            meta: Mutex::new(Meta::default()),
            stream_bytes: AtomicU64::new(0),
            connections: AtomicU32::new(0),
            limiter: RateLimiter::new(req.speed_limit),
            token: CancellationToken::new(),
            stop: AtomicU8::new(STOP_NONE),
        });
        let job = Job {
            engine: self.clone(),
            req,
            shared: shared.clone(),
        };
        self.rt.spawn(async move {
            let result = job.run(resume).await;
            let _ = tx.send(Some(result));
        });
        DownloadHandle { shared, rx }
    }
}

const STOP_NONE: u8 = 0;
const STOP_PAUSE: u8 = 1;
const STOP_CANCEL: u8 = 2;

#[derive(Debug, Default, Clone)]
struct Meta {
    final_url: String,
    total: Option<u64>,
    etag: Option<String>,
    last_modified: Option<String>,
    path: Option<PathBuf>,
    ranged: bool,
}

struct Shared {
    table: Mutex<Option<Arc<Table>>>,
    meta: Mutex<Meta>,
    /// Bytes written by a single-stream (no ranges) download.
    stream_bytes: AtomicU64,
    connections: AtomicU32,
    limiter: RateLimiter,
    token: CancellationToken,
    stop: AtomicU8,
}

impl Shared {
    fn meta(&self) -> std::sync::MutexGuard<'_, Meta> {
        self.meta
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn table(&self) -> Option<Arc<Table>> {
        self.table
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }
}

/// Control and observation of one download. Cloning gives another handle to the same job;
/// dropping handles does not stop it.
#[derive(Clone)]
pub struct DownloadHandle {
    shared: Arc<Shared>,
    rx: watch::Receiver<Option<Result<Completed, DownloadError>>>,
}

impl DownloadHandle {
    #[must_use]
    pub fn progress(&self) -> Progress {
        let meta = self.shared.meta().clone();
        let downloaded = match self.shared.table() {
            Some(t) => t.downloaded(),
            None => self.shared.stream_bytes.load(Ordering::Relaxed),
        };
        Progress {
            downloaded,
            total: meta.total,
            path: meta.path,
            connections: self.shared.connections.load(Ordering::Relaxed),
            resumable: meta.ranged,
        }
    }

    /// The state to persist for resuming; `None` until the size is known, or if the server
    /// does not support ranges. Written bytes are flushed to the OS, not necessarily fsynced.
    #[must_use]
    pub fn resume_state(&self) -> Option<ResumeState> {
        let table = self.shared.table()?;
        let meta = self.shared.meta().clone();
        Some(ResumeState {
            final_url: meta.final_url,
            total: meta.total?,
            etag: meta.etag,
            last_modified: meta.last_modified,
            path: meta.path?,
            segments: table.snapshot(),
        })
    }

    /// Stops the download, keeping what is on disk. `wait` then returns `Err(Paused)`.
    pub fn pause(&self) {
        let _ = self.shared.stop.compare_exchange(
            STOP_NONE,
            STOP_PAUSE,
            Ordering::SeqCst,
            Ordering::SeqCst,
        );
        self.shared.token.cancel();
    }

    /// Stops the download and deletes the partial file. `wait` then returns `Err(Cancelled)`.
    pub fn cancel(&self) {
        self.shared.stop.store(STOP_CANCEL, Ordering::SeqCst);
        self.shared.token.cancel();
    }

    /// Bytes per second for this download; `0` lifts the limit. Takes effect at once.
    pub fn set_speed_limit(&self, bytes_per_sec: u64) {
        self.shared.limiter.set_limit(bytes_per_sec);
    }

    #[must_use]
    pub fn is_finished(&self) -> bool {
        self.rx.borrow().is_some()
    }

    /// Waits for the end of the download.
    pub async fn wait(&self) -> Result<Completed, DownloadError> {
        let mut rx = self.rx.clone();
        let done = rx
            .wait_for(Option::is_some)
            .await
            .map_err(|_| DownloadError::Network("the download task stopped".into()))?;
        done.clone().expect("checked by wait_for")
    }
}

struct Job {
    engine: Engine,
    req: DownloadRequest,
    shared: Arc<Shared>,
}

/// What a connection works with.
struct Ctx {
    engine: Engine,
    shared: Arc<Shared>,
    table: Arc<Table>,
    part: PathBuf,
    url: String,
    validator: Option<String>,
    /// Cancelled on pause/cancel, and when another connection hits a fatal error.
    token: CancellationToken,
}

impl Job {
    async fn run(self, resume: Option<ResumeState>) -> Result<Completed, DownloadError> {
        let result = match resume {
            Some(state) => match self.resume(state).await {
                Err(DownloadError::Changed) => self.fresh().await,
                r => r,
            },
            None => self.fresh().await,
        };
        match (result, self.shared.stop.load(Ordering::SeqCst)) {
            (Ok(done), _) => Ok(done),
            (Err(_), STOP_CANCEL) => {
                let path = self.shared.meta().path.clone();
                if let Some(path) = path {
                    let _ = tokio::fs::remove_file(self.part_path(&path)).await;
                }
                Err(DownloadError::Cancelled)
            }
            (Err(_), STOP_PAUSE) => Err(DownloadError::Paused),
            (Err(e), _) => Err(e),
        }
    }

    /// Picks a free name in the target folder and creates its `.part` file exclusively,
    /// so two downloads of the same name never share one file.
    async fn reserve(
        &self,
        name: &str,
    ) -> Result<(PathBuf, PathBuf, tokio::fs::File), DownloadError> {
        loop {
            let path = unique_path(&self.req.dir, name, &self.engine.config.part_suffix);
            let part = self.part_path(&path);
            match tokio::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&part)
                .await
            {
                Ok(file) => return Ok((path, part, file)),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(e) => return Err(e.into()),
            }
        }
    }

    fn part_path(&self, path: &Path) -> PathBuf {
        let mut s = path.as_os_str().to_owned();
        s.push(&self.engine.config.part_suffix);
        PathBuf::from(s)
    }

    fn connections(&self) -> usize {
        let n = if self.req.connections == 0 {
            self.engine.config.connections
        } else {
            self.req.connections
        };
        usize::from(n.clamp(1, 32))
    }

    async fn send(&self, req: reqwest::RequestBuilder) -> Result<Response, DownloadError> {
        tokio::select! {
            () = self.shared.token.cancelled() => Err(DownloadError::Paused),
            r = req.send() => Ok(r?),
        }
    }

    async fn fresh(&self) -> Result<Completed, DownloadError> {
        url::Url::parse(&self.req.url).map_err(|e| DownloadError::InvalidUrl(e.to_string()))?;
        let resp = self
            .send(
                self.engine
                    .client
                    .get(&self.req.url)
                    .header(RANGE, "bytes=0-"),
            )
            .await?;
        let status = resp.status();
        if status != StatusCode::OK && status != StatusCode::PARTIAL_CONTENT {
            return Err(DownloadError::Http {
                status: status.as_u16(),
            });
        }

        let final_url = resp.url().to_string();
        let range_total = (status == StatusCode::PARTIAL_CONTENT)
            .then(|| header(&resp, CONTENT_RANGE).and_then(|v| parse_content_range(&v)))
            .flatten()
            .filter(|&(start, _)| start == 0)
            .and_then(|(_, total)| total);
        let name = self
            .req
            .file_name
            .clone()
            .or_else(|| {
                header(&resp, CONTENT_DISPOSITION).and_then(|v| file_name_from_disposition(&v))
            })
            .or_else(|| file_name_from_url(&final_url))
            .unwrap_or_else(|| "download".into());
        tokio::fs::create_dir_all(&self.req.dir).await?;
        let (path, part, file) = self.reserve(&sanitize_file_name(&name)).await?;

        {
            let mut meta = self.shared.meta();
            *meta = Meta {
                final_url: final_url.clone(),
                total: range_total.or(resp.content_length()),
                etag: header(&resp, ETAG),
                last_modified: header(&resp, LAST_MODIFIED),
                path: Some(path.clone()),
                ranged: range_total.is_some(),
            };
        }

        let Some(total) = range_total else {
            return self.single_stream(resp, file, &part, &path).await;
        };

        file.set_len(total).await?;
        drop(file);
        let table = Arc::new(Table::new(
            &[SegmentState {
                start: 0,
                pos: 0,
                end: total,
            }],
            self.engine.config.min_split,
        ));
        table.own(0);
        self.run_connections(table, Some((0, resp)), part, path, final_url)
            .await
    }

    async fn resume(&self, state: ResumeState) -> Result<Completed, DownloadError> {
        let part = self.part_path(&state.path);
        let on_disk = tokio::fs::metadata(&part).await.map(|m| m.len()).ok();
        if on_disk != Some(state.total) {
            return Err(DownloadError::Changed);
        }
        // Without a validator there is no way to know the remote file is the same one:
        // mixing old and new bytes would corrupt it, so start over.
        let known = Meta {
            etag: state.etag.clone(),
            last_modified: state.last_modified.clone(),
            ..Meta::default()
        };
        if validator(&known).is_none() {
            let _ = tokio::fs::remove_file(&part).await;
            return Err(DownloadError::Changed);
        }
        {
            let mut meta = self.shared.meta();
            *meta = Meta {
                final_url: state.final_url.clone(),
                total: Some(state.total),
                etag: state.etag.clone(),
                last_modified: state.last_modified.clone(),
                path: Some(state.path.clone()),
                ranged: true,
            };
        }
        let table = Arc::new(Table::new(&state.segments, self.engine.config.min_split));
        if table.is_done() {
            return self.finish(&table, &part, &state.path).await;
        }
        let first = table.take_work().ok_or(DownloadError::Changed)?;
        let (from, _) = table.range(first);

        let mut req = self
            .engine
            .client
            .get(&state.final_url)
            .header(RANGE, format!("bytes={from}-"));
        if let Some(v) = validator(&self.shared.meta()) {
            req = req.header(IF_RANGE, v);
        }
        let resp = self.send(req).await?;
        let same = resp.status() == StatusCode::PARTIAL_CONTENT
            && header(&resp, CONTENT_RANGE)
                .and_then(|v| parse_content_range(&v))
                .is_some_and(|(start, total)| start == from && total == Some(state.total));
        if !same {
            if !resp.status().is_success() && resp.status() != StatusCode::RANGE_NOT_SATISFIABLE {
                return Err(DownloadError::Http {
                    status: resp.status().as_u16(),
                });
            }
            drop(resp);
            let _ = tokio::fs::remove_file(&part).await;
            *self
                .shared
                .table
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner) = None;
            return Err(DownloadError::Changed);
        }
        self.run_connections(
            table,
            Some((first, resp)),
            part,
            state.path.clone(),
            state.final_url.clone(),
        )
        .await
    }

    async fn run_connections(
        &self,
        table: Arc<Table>,
        first: Option<(usize, Response)>,
        part: PathBuf,
        path: PathBuf,
        url: String,
    ) -> Result<Completed, DownloadError> {
        *self
            .shared
            .table
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(table.clone());
        let ctx = Arc::new(Ctx {
            engine: self.engine.clone(),
            shared: self.shared.clone(),
            table: table.clone(),
            part: part.clone(),
            url,
            validator: validator(&self.shared.meta()),
            token: self.shared.token.child_token(),
        });

        let mut workers = JoinSet::new();
        let mut first = first;
        for _ in 0..self.connections() {
            let ctx = ctx.clone();
            let initial = first.take();
            workers.spawn(async move { connection(ctx, initial).await });
        }

        let mut fatal = None;
        let mut last = None;
        while let Some(joined) = workers.join_next().await {
            match joined {
                Ok(Ok(())) => {}
                Ok(Err(e)) if e.is_transient() => last = Some(e),
                Ok(Err(e)) => {
                    if fatal.is_none() && !matches!(e, DownloadError::Paused) {
                        fatal = Some(e);
                        ctx.token.cancel();
                    }
                }
                Err(join) => {
                    fatal.get_or_insert(DownloadError::Io(join.to_string()));
                    ctx.token.cancel();
                }
            }
        }

        if self.shared.token.is_cancelled() {
            // Paused or cancelled: make what was written durable before reporting.
            if let Ok(f) = tokio::fs::OpenOptions::new().write(true).open(&part).await {
                let _ = f.sync_all().await;
            }
            return Err(DownloadError::Paused);
        }
        if table.is_done() {
            return self.finish(&table, &part, &path).await;
        }
        Err(fatal
            .or(last)
            .unwrap_or_else(|| DownloadError::Network("no connection could make progress".into())))
    }

    async fn single_stream(
        &self,
        resp: Response,
        mut file: tokio::fs::File,
        part: &Path,
        path: &Path,
    ) -> Result<Completed, DownloadError> {
        let expected = resp.content_length();
        let mut stream = resp.bytes_stream();
        self.shared.connections.store(1, Ordering::Relaxed);
        let result: Result<(), DownloadError> = async {
            loop {
                let next = tokio::select! {
                    () = self.shared.token.cancelled() => return Err(DownloadError::Paused),
                    n = tokio::time::timeout(self.engine.config.read_timeout, stream.next()) => n,
                };
                let chunk = match next {
                    Err(_) => return Err(DownloadError::Network("no data from the server".into())),
                    Ok(None) => return Ok(()),
                    Ok(Some(c)) => c?,
                };
                let n = chunk.len() as u64;
                self.shared.limiter.acquire(n).await;
                self.engine.global.acquire(n).await;
                file.write_all(&chunk).await?;
                self.shared.stream_bytes.fetch_add(n, Ordering::Relaxed);
            }
        }
        .await;
        self.shared.connections.store(0, Ordering::Relaxed);
        file.flush().await?;
        result?;
        let written = self.shared.stream_bytes.load(Ordering::Relaxed);
        if expected.is_some_and(|e| e != written) {
            return Err(DownloadError::Network(
                "the server closed the connection early".into(),
            ));
        }
        file.sync_all().await?;
        drop(file);
        self.rename(part, path, written).await
    }

    async fn finish(
        &self,
        table: &Table,
        part: &Path,
        path: &Path,
    ) -> Result<Completed, DownloadError> {
        let f = tokio::fs::OpenOptions::new().write(true).open(part).await?;
        f.sync_all().await?;
        drop(f);
        self.rename(part, path, table.downloaded()).await
    }

    async fn rename(
        &self,
        part: &Path,
        path: &Path,
        size: u64,
    ) -> Result<Completed, DownloadError> {
        // Someone may have created a file with this name meanwhile.
        let target = if tokio::fs::try_exists(path).await.unwrap_or(false) {
            let dir = path.parent().unwrap_or(Path::new("."));
            let name = path.file_name().map(|n| n.to_string_lossy().into_owned());
            unique_path(
                dir,
                &name.unwrap_or_default(),
                &self.engine.config.part_suffix,
            )
        } else {
            path.to_path_buf()
        };
        tokio::fs::rename(part, &target).await?;
        self.shared.meta().path = Some(target.clone());
        Ok(Completed { path: target, size })
    }
}

/// One connection: works on segments until there is nothing left to take.
async fn connection(
    ctx: Arc<Ctx>,
    initial: Option<(usize, Response)>,
) -> Result<(), DownloadError> {
    let mut file = tokio::fs::OpenOptions::new()
        .write(true)
        .open(&ctx.part)
        .await?;
    let mut next = initial;
    let result = loop {
        let (idx, resp) = match next.take() {
            Some((i, r)) => (i, Some(r)),
            None => match ctx.table.take_work() {
                Some(i) => (i, None),
                None => break Ok(()),
            },
        };
        if let Err(e) = segment(&ctx, &mut file, idx, resp).await {
            break Err(e);
        }
    };
    let _ = file.flush().await;
    result
}

/// Downloads one segment, retrying transient errors. Gives the segment up on failure.
async fn segment(
    ctx: &Ctx,
    file: &mut tokio::fs::File,
    idx: usize,
    mut resp: Option<Response>,
) -> Result<(), DownloadError> {
    let mut failures = 0u32;
    loop {
        let (from, end) = ctx.table.range(idx);
        if from >= end {
            return Ok(());
        }
        let attempt = async {
            let r = match resp.take() {
                Some(r) => r,
                None => request_range(ctx, from, end).await?,
            };
            ctx.shared.connections.fetch_add(1, Ordering::Relaxed);
            let streamed = stream_into(ctx, file, idx, r).await;
            ctx.shared.connections.fetch_sub(1, Ordering::Relaxed);
            streamed
        };
        let err = match attempt.await {
            Ok(()) => {
                let (pos, end) = ctx.table.range(idx);
                if pos >= end {
                    return Ok(());
                }
                DownloadError::Network("the server closed the connection early".into())
            }
            Err(e) => e,
        };
        ctx.table.rewind(idx);
        if ctx.token.is_cancelled() {
            ctx.table.release(idx);
            return Err(DownloadError::Paused);
        }
        if !err.is_transient() {
            ctx.table.release(idx);
            return Err(err);
        }
        let (now, _) = ctx.table.range(idx);
        failures = if now > from { 1 } else { failures + 1 };
        if failures > ctx.engine.config.max_retries {
            ctx.table.release(idx);
            return Err(err);
        }
        tokio::select! {
            () = ctx.token.cancelled() => {
                ctx.table.release(idx);
                return Err(DownloadError::Paused);
            }
            () = tokio::time::sleep(backoff(failures)) => {}
        }
    }
}

async fn request_range(ctx: &Ctx, from: u64, end: u64) -> Result<Response, DownloadError> {
    let mut req = ctx
        .engine
        .client
        .get(&ctx.url)
        .header(RANGE, format!("bytes={from}-{}", end - 1));
    if let Some(v) = &ctx.validator {
        req = req.header(IF_RANGE, v);
    }
    let resp = tokio::select! {
        () = ctx.token.cancelled() => return Err(DownloadError::Paused),
        r = req.send() => r?,
    };
    match resp.status() {
        StatusCode::PARTIAL_CONTENT => {
            let start = header(&resp, CONTENT_RANGE).and_then(|v| parse_content_range(&v));
            if start.is_some_and(|(s, _)| s == from) {
                Ok(resp)
            } else {
                Err(DownloadError::Changed)
            }
        }
        // A 200 to a range request with If-Range: the file changed.
        StatusCode::OK => Err(DownloadError::Changed),
        s => Err(DownloadError::Http { status: s.as_u16() }),
    }
}

async fn stream_into(
    ctx: &Ctx,
    file: &mut tokio::fs::File,
    idx: usize,
    resp: Response,
) -> Result<(), DownloadError> {
    let mut stream = resp.bytes_stream();
    loop {
        let next = tokio::select! {
            () = ctx.token.cancelled() => return Err(DownloadError::Paused),
            n = tokio::time::timeout(ctx.engine.config.read_timeout, stream.next()) => n,
        };
        let chunk = match next {
            Err(_) => return Err(DownloadError::Network("no data from the server".into())),
            Ok(None) => return Ok(()),
            Ok(Some(c)) => c?,
        };
        let mut data = &chunk[..];
        while !data.is_empty() {
            let (offset, n) = ctx.table.claim(idx, data.len() as u64);
            if n == 0 {
                // Finished, or another connection took the rest: drop this connection.
                return Ok(());
            }
            ctx.shared.limiter.acquire(n).await;
            ctx.engine.global.acquire(n).await;
            let len = usize::try_from(n).expect("n <= data.len()");
            file.seek(SeekFrom::Start(offset)).await?;
            file.write_all(&data[..len]).await?;
            // Count bytes only once they reached the OS, so a saved state never claims data
            // that a crash of the app could lose.
            file.flush().await?;
            ctx.table.commit(idx, n);
            data = &data[len..];
        }
    }
}

/// 0.5 s · 2ⁿ, at most 30 s, plus up to 25 % jitter.
fn backoff(failures: u32) -> Duration {
    let base = 500u64.saturating_mul(1 << failures.min(6)).min(30_000);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| u64::from(d.subsec_nanos()));
    Duration::from_millis(base + nanos % (base / 4 + 1))
}

fn header(resp: &Response, name: reqwest::header::HeaderName) -> Option<String> {
    resp.headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string)
}

/// `If-Range` value: a strong ETag, else Last-Modified.
fn validator(meta: &Meta) -> Option<String> {
    meta.etag
        .clone()
        .filter(|e| !e.starts_with("W/"))
        .or_else(|| meta.last_modified.clone())
}

/// `bytes 100-199/1000` gives `(100, Some(1000))`; `bytes 100-199/*` gives `(100, None)`.
fn parse_content_range(value: &str) -> Option<(u64, Option<u64>)> {
    let rest = value.trim().strip_prefix("bytes ")?;
    let (range, total) = rest.split_once('/')?;
    let (start, _) = range.split_once('-')?;
    let start = start.trim().parse().ok()?;
    let total = match total.trim() {
        "*" => None,
        t => Some(t.parse().ok()?),
    };
    Some((start, total))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_content_range() {
        assert_eq!(
            parse_content_range("bytes 0-99/1000"),
            Some((0, Some(1000)))
        );
        assert_eq!(parse_content_range("bytes 5-9/*"), Some((5, None)));
        assert_eq!(parse_content_range("items 0-1/2"), None);
    }

    #[test]
    fn backoff_grows_and_caps() {
        assert!(backoff(0) >= Duration::from_millis(500));
        assert!(backoff(3) >= Duration::from_secs(4));
        assert!(backoff(30) <= Duration::from_millis(37_500));
    }
}
