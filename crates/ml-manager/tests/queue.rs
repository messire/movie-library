//! Manager tests against a small local HTTP server with range support.

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use ml_db::{Db, DownloadStatus};
use ml_download::{Engine, EngineConfig};
use ml_manager::{DownloadSettings, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

fn body(size: usize) -> Vec<u8> {
    (0..size).map(|i| ((i * 7 + i / 13) % 253) as u8).collect()
}

/// Serves `/<name>` with ranges, sending 16 KiB per `delay`.
async fn server(data: Arc<Vec<u8>>, delay: Duration) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        loop {
            let (mut sock, _) = listener.accept().await.unwrap();
            let data = data.clone();
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut tmp = [0u8; 1024];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match sock.read(&mut tmp).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => buf.extend_from_slice(&tmp[..n]),
                    }
                }
                let head = String::from_utf8_lossy(&buf).to_lowercase();
                let total = data.len();
                let (a, b) = head
                    .lines()
                    .find_map(|l| l.strip_prefix("range: bytes="))
                    .map(|r| {
                        let (a, b) = r.trim().split_once('-').unwrap();
                        let b = if b.is_empty() {
                            total - 1
                        } else {
                            b.parse::<usize>().unwrap()
                        };
                        (a.parse::<usize>().unwrap(), b.min(total - 1))
                    })
                    .unwrap_or((0, total - 1));
                let resp = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {a}-{b}/{total}\r\n\
                     Content-Length: {}\r\nETag: \"x\"\r\nConnection: close\r\n\r\n",
                    b - a + 1
                );
                if sock.write_all(resp.as_bytes()).await.is_err() {
                    return;
                }
                for chunk in data[a..=b].chunks(16 * 1024) {
                    if sock.write_all(chunk).await.is_err() {
                        return;
                    }
                    tokio::time::sleep(delay).await;
                }
            });
        }
    });
    format!("http://{addr}")
}

fn manager(db: Arc<Db>, dir: &Path) -> Manager {
    let config = EngineConfig {
        min_split: 256 * 1024,
        ..EngineConfig::default()
    };
    let engine = Engine::new(config, tokio::runtime::Handle::current()).unwrap();
    Manager::new(db, engine, None, tokio::runtime::Handle::current(), dir).unwrap()
}

async fn wait_for(db: &Db, id: i64, status: DownloadStatus) {
    for _ in 0..200 {
        if db.download(id).unwrap().status == status {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!(
        "download {id} never became {status:?}: {:?}",
        db.download(id).unwrap()
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn downloads_queue_and_reports_completion() {
    let data = Arc::new(body(1024 * 1024));
    let base = server(data.clone(), Duration::ZERO).await;
    let dir = tempfile::tempdir().unwrap();
    let db = Arc::new(Db::open_in_memory().unwrap());
    let m = manager(db.clone(), dir.path());
    m.set_settings(DownloadSettings {
        max_active: 1,
        ..m.settings()
    })
    .unwrap();

    let finished = Arc::new(Mutex::new(Vec::new()));
    let f = finished.clone();
    m.set_on_complete(Arc::new(move |r| f.lock().unwrap().push(r.id)));

    let a = m.add(&format!("{base}/a.mkv"), None).unwrap();
    let b = m.add(&format!("{base}/b.mkv"), None).unwrap();
    wait_for(&db, a.id, DownloadStatus::Completed).await;
    wait_for(&db, b.id, DownloadStatus::Completed).await;
    m.idle().await;

    for (id, name) in [(a.id, "a.mkv"), (b.id, "b.mkv")] {
        let r = db.download(id).unwrap();
        assert_eq!(
            r.path.as_deref(),
            Some(dir.path().join(name).to_str().unwrap())
        );
        assert_eq!(std::fs::read(dir.path().join(name)).unwrap(), *data);
        assert_eq!(r.downloaded, data.len() as u64);
    }
    assert_eq!(*finished.lock().unwrap(), [a.id, b.id]);
}

#[tokio::test(flavor = "multi_thread")]
async fn continues_after_a_restart() {
    let data = Arc::new(body(3 * 1024 * 1024));
    let base = server(data.clone(), Duration::from_millis(100)).await;
    let dir = tempfile::tempdir().unwrap();
    let db_path = dir.path().join("test.db");
    let downloads = dir.path().join("dl");

    let db = Arc::new(Db::open(&db_path).unwrap());
    let m = manager(db.clone(), &downloads);
    m.set_settings(DownloadSettings {
        connections: 2,
        ..m.settings()
    })
    .unwrap();
    let a = m.add(&format!("{base}/movie.mkv"), None).unwrap();
    wait_for(&db, a.id, DownloadStatus::Running).await;
    // Let it run past a checkpoint, then pause.
    tokio::time::sleep(Duration::from_millis(2600)).await;
    m.pause(a.id).unwrap();
    wait_for(&db, a.id, DownloadStatus::Paused).await;
    m.idle().await;
    let paused = db.download(a.id).unwrap();
    assert!(paused.downloaded > 0 && paused.downloaded < data.len() as u64);
    assert!(paused.resume.is_some());
    drop(m);
    drop(db);

    // "Restart": a new manager on the same database.
    let db = Arc::new(Db::open(&db_path).unwrap());
    let m = manager(db.clone(), &downloads);
    m.resume(a.id).unwrap();
    wait_for(&db, a.id, DownloadStatus::Completed).await;
    m.idle().await;
    assert_eq!(std::fs::read(downloads.join("movie.mkv")).unwrap(), *data);
}

#[tokio::test(flavor = "multi_thread")]
async fn removing_a_running_download_deletes_the_partial_file() {
    let data = Arc::new(body(2 * 1024 * 1024));
    let base = server(data, Duration::from_millis(20)).await;
    let dir = tempfile::tempdir().unwrap();
    let db = Arc::new(Db::open_in_memory().unwrap());
    let m = manager(db.clone(), dir.path());
    let a = m.add(&format!("{base}/x.mkv"), None).unwrap();
    wait_for(&db, a.id, DownloadStatus::Running).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    m.remove(a.id, false).unwrap();
    m.idle().await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(db.downloads().unwrap().is_empty());
    assert!(!dir.path().join("x.mkv.part").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn rejects_unsupported_links() {
    let dir = tempfile::tempdir().unwrap();
    let db = Arc::new(Db::open_in_memory().unwrap());
    let m = manager(db, dir.path());
    assert!(m.add("ftp://example.org/a", None).is_err());
    assert!(m.add("just text", None).is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn torrents_fail_clearly_without_a_client() {
    let dir = tempfile::tempdir().unwrap();
    let db = Arc::new(Db::open_in_memory().unwrap());
    let m = manager(db.clone(), dir.path());
    let a = m
        .add(
            "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567",
            None,
        )
        .unwrap();
    let r = db.download(a.id).unwrap();
    assert_eq!(r.status, DownloadStatus::Failed);
    assert!(r.error.unwrap().contains("торренты недоступны"));
}
