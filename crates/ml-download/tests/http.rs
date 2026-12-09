//! End-to-end tests against a small local HTTP server.

use std::sync::Arc;
use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};
use std::time::Duration;

use ml_download::{DownloadError, DownloadRequest, Engine, EngineConfig};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// Test file content: a byte pattern that differs per offset and per version.
fn data(size: usize, version: u8) -> Vec<u8> {
    (0..size)
        .map(|i| ((i * 31 + i / 7 + usize::from(version) * 13) % 251) as u8)
        .collect()
}

#[derive(Clone)]
struct Options {
    ranges: bool,
    /// Pause after each 16 KiB chunk.
    delay: Duration,
    /// The first `n` responses stop after sending this many body bytes.
    drop_after: Option<(u32, usize)>,
    etag: &'static str,
    disposition: Option<&'static str>,
    status: u16,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            ranges: true,
            delay: Duration::ZERO,
            drop_after: None,
            etag: "\"v1\"",
            disposition: None,
            status: 200,
        }
    }
}

struct Server {
    url: String,
    requests: Arc<AtomicUsize>,
    ranged_from_nonzero: Arc<AtomicUsize>,
    state: Arc<std::sync::Mutex<(Vec<u8>, Options)>>,
}

impl Server {
    async fn start(body: Vec<u8>, opts: Options) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let requests = Arc::new(AtomicUsize::new(0));
        let nonzero = Arc::new(AtomicUsize::new(0));
        let dropped = Arc::new(AtomicU32::new(0));
        let state = Arc::new(std::sync::Mutex::new((body, opts)));
        let (r, n, s) = (requests.clone(), nonzero.clone(), state.clone());
        tokio::spawn(async move {
            loop {
                let (sock, _) = listener.accept().await.unwrap();
                let (r, n, s, d) = (r.clone(), n.clone(), s.clone(), dropped.clone());
                tokio::spawn(async move {
                    let _ = serve(sock, r, n, s, d).await;
                });
            }
        });
        Self {
            url: format!("http://{addr}/files/movie.mkv"),
            requests,
            ranged_from_nonzero: nonzero,
            state,
        }
    }

    fn set(&self, body: Vec<u8>, etag: &'static str) {
        let mut s = self.state.lock().unwrap();
        s.0 = body;
        s.1.etag = etag;
    }
}

async fn serve(
    mut sock: TcpStream,
    requests: Arc<AtomicUsize>,
    nonzero: Arc<AtomicUsize>,
    state: Arc<std::sync::Mutex<(Vec<u8>, Options)>>,
    dropped: Arc<AtomicU32>,
) -> std::io::Result<()> {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 1024];
    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = sock.read(&mut tmp).await?;
        if n == 0 {
            return Ok(());
        }
        buf.extend_from_slice(&tmp[..n]);
    }
    requests.fetch_add(1, Ordering::SeqCst);
    let head = String::from_utf8_lossy(&buf).to_string();
    let header = |name: &str| {
        head.lines().find_map(|l| {
            let (k, v) = l.split_once(':')?;
            k.trim()
                .eq_ignore_ascii_case(name)
                .then(|| v.trim().to_string())
        })
    };
    let (body, opts) = state.lock().unwrap().clone();
    if opts.status != 200 {
        let resp = format!(
            "HTTP/1.1 {} Nope\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            opts.status
        );
        sock.write_all(resp.as_bytes()).await?;
        return Ok(());
    }

    let total = body.len();
    let mut range = None;
    if opts.ranges
        && let Some(r) = header("range").and_then(|r| r.strip_prefix("bytes=").map(str::to_string))
    {
        let if_range_ok = header("if-range").is_none_or(|v| v == opts.etag);
        if if_range_ok {
            let (a, b) = r.split_once('-').unwrap();
            let a: usize = a.parse().unwrap();
            let b: usize = if b.is_empty() {
                total - 1
            } else {
                b.parse::<usize>().unwrap().min(total - 1)
            };
            range = Some((a, b));
        }
    }

    let mut head = String::new();
    let slice = match range {
        Some((a, b)) => {
            if a > 0 {
                nonzero.fetch_add(1, Ordering::SeqCst);
            }
            head.push_str(&format!(
                "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {a}-{b}/{total}\r\n"
            ));
            &body[a..=b]
        }
        None => {
            head.push_str("HTTP/1.1 200 OK\r\n");
            &body[..]
        }
    };
    head.push_str(&format!(
        "Content-Length: {}\r\nConnection: close\r\n",
        slice.len()
    ));
    if !opts.etag.is_empty() {
        head.push_str(&format!("ETag: {}\r\n", opts.etag));
    }
    if opts.ranges {
        head.push_str("Accept-Ranges: bytes\r\n");
    }
    if let Some(d) = opts.disposition {
        head.push_str(&format!("Content-Disposition: {d}\r\n"));
    }
    head.push_str("\r\n");
    sock.write_all(head.as_bytes()).await?;

    let limit = match opts.drop_after {
        Some((times, after)) if dropped.fetch_add(1, Ordering::SeqCst) < times => {
            after.min(slice.len())
        }
        _ => slice.len(),
    };
    for chunk in slice[..limit].chunks(16 * 1024) {
        sock.write_all(chunk).await?;
        if !opts.delay.is_zero() {
            tokio::time::sleep(opts.delay).await;
        }
    }
    sock.shutdown().await?;
    Ok(())
}

fn engine() -> Engine {
    let config = EngineConfig {
        min_split: 256 * 1024,
        read_timeout: Duration::from_secs(5),
        max_retries: 5,
        ..EngineConfig::default()
    };
    Engine::new(config, tokio::runtime::Handle::current()).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn downloads_with_several_connections() {
    let body = data(8 * 1024 * 1024, 1);
    let server = Server::start(body.clone(), Options::default()).await;
    let dir = tempfile::tempdir().unwrap();
    let mut req = DownloadRequest::new(&server.url, dir.path());
    req.connections = 4;

    let done = engine().start(req, None).wait().await.unwrap();
    assert_eq!(done.path, dir.path().join("movie.mkv"));
    assert_eq!(done.size, body.len() as u64);
    assert_eq!(std::fs::read(&done.path).unwrap(), body);
    assert!(
        server.ranged_from_nonzero.load(Ordering::SeqCst) >= 3,
        "used several ranges"
    );
    assert!(!dir.path().join("movie.mkv.part").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn works_without_range_support() {
    let body = data(600 * 1024, 1);
    let server = Server::start(
        body.clone(),
        Options {
            ranges: false,
            ..Options::default()
        },
    )
    .await;
    let dir = tempfile::tempdir().unwrap();
    let h = engine().start(DownloadRequest::new(&server.url, dir.path()), None);
    let done = h.wait().await.unwrap();
    assert_eq!(std::fs::read(&done.path).unwrap(), body);
    assert!(!h.progress().resumable);
    assert!(h.resume_state().is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn retries_dropped_connections() {
    let body = data(3 * 1024 * 1024, 1);
    let opts = Options {
        drop_after: Some((4, 100_000)),
        ..Options::default()
    };
    let server = Server::start(body.clone(), opts).await;
    let dir = tempfile::tempdir().unwrap();
    let done = engine()
        .start(DownloadRequest::new(&server.url, dir.path()), None)
        .wait()
        .await
        .unwrap();
    assert_eq!(std::fs::read(&done.path).unwrap(), body);
}

#[tokio::test(flavor = "multi_thread")]
async fn pauses_and_resumes_from_saved_state() {
    let body = data(4 * 1024 * 1024, 1);
    let opts = Options {
        delay: Duration::from_millis(20),
        ..Options::default()
    };
    let server = Server::start(body.clone(), opts).await;
    let dir = tempfile::tempdir().unwrap();
    let engine = engine();
    let mut req = DownloadRequest::new(&server.url, dir.path());
    req.connections = 2;

    let h = engine.start(req.clone(), None);
    tokio::time::sleep(Duration::from_millis(500)).await;
    h.pause();
    assert_eq!(h.wait().await, Err(DownloadError::Paused));
    let state = h.resume_state().expect("resumable");
    let before = state.downloaded();
    assert!(before > 0 && before < body.len() as u64, "{before}");
    // The state survives a round trip through JSON (that's how the app stores it).
    let state = serde_json::from_str(&serde_json::to_string(&state).unwrap()).unwrap();

    let requests_before = server.requests.load(Ordering::SeqCst);
    let h = engine.start(req, Some(state));
    let done = h.wait().await.unwrap();
    assert_eq!(std::fs::read(&done.path).unwrap(), body);
    assert!(server.requests.load(Ordering::SeqCst) > requests_before);
}

#[tokio::test(flavor = "multi_thread")]
async fn starts_over_when_the_file_changed() {
    let v1 = data(2 * 1024 * 1024, 1);
    let opts = Options {
        delay: Duration::from_millis(20),
        ..Options::default()
    };
    let server = Server::start(v1, opts).await;
    let dir = tempfile::tempdir().unwrap();
    let engine = engine();
    let req = DownloadRequest::new(&server.url, dir.path());

    let h = engine.start(req.clone(), None);
    tokio::time::sleep(Duration::from_millis(300)).await;
    h.pause();
    let _ = h.wait().await;
    let state = h.resume_state().unwrap();

    let v2 = data(2 * 1024 * 1024 + 10, 2);
    server.set(v2.clone(), "\"v2\"");
    let done = engine.start(req, Some(state)).wait().await.unwrap();
    assert_eq!(std::fs::read(&done.path).unwrap(), v2);
}

#[tokio::test(flavor = "multi_thread")]
async fn starts_over_when_the_server_gives_no_validator() {
    let v1 = data(2 * 1024 * 1024, 1);
    let opts = Options {
        delay: Duration::from_millis(20),
        etag: "",
        ..Options::default()
    };
    let server = Server::start(v1, opts).await;
    let dir = tempfile::tempdir().unwrap();
    let engine = engine();
    let req = DownloadRequest::new(&server.url, dir.path());

    let h = engine.start(req.clone(), None);
    tokio::time::sleep(Duration::from_millis(300)).await;
    h.pause();
    let _ = h.wait().await;
    let state = h.resume_state().unwrap();
    assert!(state.downloaded() > 0);

    // Same size, different bytes, and nothing to tell them apart.
    let v2 = data(2 * 1024 * 1024, 2);
    server.set(v2.clone(), "");
    let done = engine.start(req, Some(state)).wait().await.unwrap();
    assert_eq!(std::fs::read(&done.path).unwrap(), v2);
}

#[tokio::test(flavor = "multi_thread")]
async fn simultaneous_downloads_of_one_name_get_separate_files() {
    let body = data(1024 * 1024, 1);
    let opts = Options {
        delay: Duration::from_millis(5),
        ..Options::default()
    };
    let server = Server::start(body.clone(), opts).await;
    let dir = tempfile::tempdir().unwrap();
    let engine = engine();
    let handles: Vec<_> = (0..4)
        .map(|_| engine.start(DownloadRequest::new(&server.url, dir.path()), None))
        .collect();
    let mut paths = Vec::new();
    for h in handles {
        let done = h.wait().await.unwrap();
        assert_eq!(std::fs::read(&done.path).unwrap(), body);
        paths.push(done.path);
    }
    paths.sort();
    paths.dedup();
    assert_eq!(paths.len(), 4, "{paths:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn cancel_deletes_the_partial_file() {
    let body = data(4 * 1024 * 1024, 1);
    let opts = Options {
        delay: Duration::from_millis(20),
        ..Options::default()
    };
    let server = Server::start(body, opts).await;
    let dir = tempfile::tempdir().unwrap();
    let h = engine().start(DownloadRequest::new(&server.url, dir.path()), None);
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(dir.path().join("movie.mkv.part").exists());
    h.cancel();
    assert_eq!(h.wait().await, Err(DownloadError::Cancelled));
    assert!(!dir.path().join("movie.mkv.part").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn reports_http_errors() {
    let server = Server::start(
        vec![],
        Options {
            status: 404,
            ..Options::default()
        },
    )
    .await;
    let dir = tempfile::tempdir().unwrap();
    let r = engine()
        .start(DownloadRequest::new(&server.url, dir.path()), None)
        .wait()
        .await;
    assert_eq!(r, Err(DownloadError::Http { status: 404 }));
}

#[tokio::test(flavor = "multi_thread")]
async fn names_files_from_the_server_without_overwriting() {
    let body = data(1000, 1);
    let opts = Options {
        disposition: Some("attachment; filename=\"Alien (1979).mp4\""),
        ..Options::default()
    };
    let server = Server::start(body.clone(), opts).await;
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("Alien (1979).mp4"), b"old").unwrap();
    let done = engine()
        .start(DownloadRequest::new(&server.url, dir.path()), None)
        .wait()
        .await
        .unwrap();
    assert_eq!(done.path, dir.path().join("Alien (1979) (1).mp4"));
    assert_eq!(
        std::fs::read(dir.path().join("Alien (1979).mp4")).unwrap(),
        b"old"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn rejects_bad_addresses() {
    let dir = tempfile::tempdir().unwrap();
    let r = engine()
        .start(DownloadRequest::new("not a url", dir.path()), None)
        .wait()
        .await;
    assert!(matches!(r, Err(DownloadError::InvalidUrl(_))));
}
