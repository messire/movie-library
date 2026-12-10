//! A torrent download through the manager, from a local seeding session (no internet).

use std::net::SocketAddr;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use ml_db::{Db, DownloadStatus};
use ml_download::{Engine, EngineConfig};
use ml_manager::Manager;
use ml_torrent::{TorrentAdd, TorrentClient, TorrentConfig};

const PIECE: usize = 32 * 1024;

fn torrent_file(name: &str, content: &[u8]) -> Vec<u8> {
    torrent_file_with(name, content, None)
}

/// A .torrent; with `announce`, it names an HTTP tracker.
fn torrent_file_with(name: &str, content: &[u8], announce: Option<&str>) -> Vec<u8> {
    use sha1::{Digest, Sha1};
    let mut pieces = Vec::new();
    for chunk in content.chunks(PIECE) {
        pieces.extend_from_slice(&Sha1::digest(chunk));
    }
    let head = announce.map_or_else(String::new, |a| format!("8:announce{}:{a}", a.len()));
    let mut t = format!(
        "d{head}4:infod6:lengthi{}e4:name{}:{name}",
        content.len(),
        name.len()
    )
    .into_bytes();
    t.extend_from_slice(format!("12:piece lengthi{PIECE}e6:pieces{}:", pieces.len()).as_bytes());
    t.extend_from_slice(&pieces);
    t.extend_from_slice(b"ee");
    t
}

/// A minimal HTTP tracker on 127.0.0.1 that always names one peer (the local seeder, whose port
/// is set once known). Peers given only when adding a paused torrent can be lost by the time it
/// is resumed; a tracker is asked again, so the download does not depend on that timing.
async fn tracker() -> (String, Arc<std::sync::atomic::AtomicU16>) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/announce", listener.local_addr().unwrap());
    let peer = Arc::new(std::sync::atomic::AtomicU16::new(0));
    let p = peer.clone();
    tokio::spawn(async move {
        loop {
            let Ok((mut conn, _)) = listener.accept().await else {
                return;
            };
            let port = p.load(std::sync::atomic::Ordering::SeqCst);
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut b = [0u8; 512];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match conn.read(&mut b).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => buf.extend_from_slice(&b[..n]),
                    }
                }
                let mut body = b"d8:intervali5e5:peers6:".to_vec();
                body.extend_from_slice(&[127, 0, 0, 1]);
                body.extend_from_slice(&port.to_be_bytes());
                body.push(b'e');
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = conn.write_all(head.as_bytes()).await;
                let _ = conn.write_all(&body).await;
            });
        }
    });
    (url, peer)
}

async fn client(state: &Path, out: &Path) -> TorrentClient {
    TorrentClient::start(TorrentConfig {
        state_dir: state.to_path_buf(),
        default_output: out.to_path_buf(),
        listen_port: None,
        dht: false,
    })
    .await
    .unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn downloads_a_torrent_and_reports_completion() {
    // RUST_LOG=librqbit=debug shows peer and tracker traffic when this needs a look.
    let _ = tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .with_test_writer()
        .try_init();
    // The torrent library needs IPv6 sockets; some containers have none.
    if std::net::UdpSocket::bind("[::]:0").is_err() {
        eprintln!("skipped: this system has no IPv6 sockets");
        return;
    }
    let content: Vec<u8> = (0..700_000).map(|i| (i % 241) as u8).collect();
    let dir = tempfile::tempdir().unwrap();
    let torrent = dir.path().join("t.torrent");
    let (announce, tracker_peer) = tracker().await;
    std::fs::write(
        &torrent,
        torrent_file_with("Alien (1979).mkv", &content, Some(&announce)),
    )
    .unwrap();

    let seed_out = dir.path().join("seed");
    std::fs::create_dir_all(&seed_out).unwrap();
    std::fs::write(seed_out.join("Alien (1979).mkv"), &content).unwrap();
    let seeder = client(&dir.path().join("seed-state"), &seed_out).await;
    let hash = seeder
        .add(TorrentAdd {
            source: torrent.display().to_string(),
            output_dir: seed_out,
            paused: false,
            peers: vec![],
        })
        .await
        .unwrap();
    let port = seeder.listen_port().unwrap();
    tracker_peer.store(port, std::sync::atomic::Ordering::SeqCst);
    // The seeder checks its file before it serves anyone. A leecher that knocks earlier is
    // turned away and retries only after a back-off longer than this test waits; that is what
    // failed on slow first runs (a freshly built binary being scanned on Windows).
    for _ in 0..300 {
        if seeder.progress(&hash).is_ok_and(|p| p.finished) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!(
        seeder.progress(&hash).unwrap().finished,
        "seeder did not get ready"
    );

    // The leecher's session learns about the seeder before the manager adds the torrent.
    let out = dir.path().join("dl");
    let leecher = client(&dir.path().join("leech-state"), &out).await;
    leecher
        .add(TorrentAdd {
            source: torrent.display().to_string(),
            output_dir: out.clone(),
            paused: true,
            peers: vec![SocketAddr::from(([127, 0, 0, 1], port))],
        })
        .await
        .unwrap();

    let db = Arc::new(Db::open_in_memory().unwrap());
    let engine = Engine::new(EngineConfig::default(), tokio::runtime::Handle::current()).unwrap();
    let m = Manager::new(
        db.clone(),
        engine,
        Some(leecher.clone()),
        tokio::runtime::Handle::current(),
        &out,
    )
    .unwrap();
    let done = Arc::new(Mutex::new(Vec::new()));
    let d = done.clone();
    m.set_on_complete(Arc::new(move |r| d.lock().unwrap().push(r.path.clone())));

    let rec = m.add(&torrent.display().to_string(), None).unwrap();
    for _ in 0..300 {
        if db.download(rec.id).unwrap().status == DownloadStatus::Completed {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let r = db.download(rec.id).unwrap();
    assert_eq!(r.status, DownloadStatus::Completed, "{r:?}");
    let path = out.join("Alien (1979).mkv");
    assert_eq!(r.path.as_deref(), Some(path.to_str().unwrap()));
    assert_eq!(std::fs::read(&path).unwrap(), content);
    assert_eq!(*done.lock().unwrap(), [Some(path.display().to_string())]);

    // Removing with files deletes the data and drops it from the session.
    m.remove(rec.id, true).unwrap();
    for _ in 0..50 {
        if !path.exists() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!(!path.exists());
    seeder.stop().await;
    leecher.stop().await;
}

fn has_ipv6() -> bool {
    let ok = std::net::UdpSocket::bind("[::]:0").is_ok();
    if !ok {
        eprintln!("skipped: this system has no IPv6 sockets");
    }
    ok
}

async fn wait_for(db: &Db, id: i64, status: DownloadStatus) -> ml_db::DownloadRecord {
    for _ in 0..100 {
        let r = db.download(id).unwrap();
        if r.status == status {
            return r;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    db.download(id).unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_torrent_frees_its_slot_for_the_queue() {
    if !has_ipv6() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("dl");
    let c = client(&dir.path().join("state"), &out).await;
    let db = Arc::new(Db::open_in_memory().unwrap());
    let engine = Engine::new(EngineConfig::default(), tokio::runtime::Handle::current()).unwrap();
    let m = Manager::new(
        db.clone(),
        engine,
        Some(c.clone()),
        tokio::runtime::Handle::current(),
        &out,
    )
    .unwrap();
    let mut s = m.settings();
    s.max_active = 1;
    m.set_settings(s).unwrap();

    let first = m
        .add(
            &dir.path().join("gone-1.torrent").display().to_string(),
            None,
        )
        .unwrap();
    let second = m
        .add(
            &dir.path().join("gone-2.torrent").display().to_string(),
            None,
        )
        .unwrap();
    assert_eq!(
        wait_for(&db, first.id, DownloadStatus::Failed).await.status,
        DownloadStatus::Failed
    );
    // The second one only fails if it was started after the first gave up its slot.
    assert_eq!(
        wait_for(&db, second.id, DownloadStatus::Failed)
            .await
            .status,
        DownloadStatus::Failed
    );
    c.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn resumes_a_paused_torrent_without_its_file() {
    if !has_ipv6() {
        return;
    }
    let content: Vec<u8> = (0..300_000).map(|i| (i % 233) as u8).collect();
    let dir = tempfile::tempdir().unwrap();
    let torrent = dir.path().join("t.torrent");
    std::fs::write(&torrent, torrent_file("Solaris (1972).mkv", &content)).unwrap();
    let out = dir.path().join("dl");
    // No peers: the torrent stays unfinished.
    let c = client(&dir.path().join("state"), &out).await;
    let db = Arc::new(Db::open_in_memory().unwrap());
    let engine = Engine::new(EngineConfig::default(), tokio::runtime::Handle::current()).unwrap();
    let m = Manager::new(
        db.clone(),
        engine,
        Some(c.clone()),
        tokio::runtime::Handle::current(),
        &out,
    )
    .unwrap();

    let rec = m.add(&torrent.display().to_string(), None).unwrap();
    for _ in 0..100 {
        if db.download(rec.id).unwrap().resume.is_some() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    m.pause(rec.id).unwrap();
    wait_for(&db, rec.id, DownloadStatus::Paused).await;
    std::fs::remove_file(&torrent).unwrap();

    m.resume(rec.id).unwrap();
    tokio::time::sleep(Duration::from_secs(2)).await;
    let r = db.download(rec.id).unwrap();
    assert_eq!(r.status, DownloadStatus::Running, "{r:?}");
    c.stop().await;
}

/// A torrent the session already holds for another folder (seeding from an earlier download,
/// or left after its entry was removed) must still be saved where the new download asks.
#[tokio::test(flavor = "multi_thread")]
async fn a_torrent_already_in_the_session_goes_to_the_chosen_folder() {
    if std::net::UdpSocket::bind("[::]:0").is_err() {
        eprintln!("skipped: this system has no IPv6 sockets");
        return;
    }
    let content: Vec<u8> = (0..300_000).map(|i| (i % 239) as u8).collect();
    let dir = tempfile::tempdir().unwrap();
    let torrent = dir.path().join("t.torrent");
    std::fs::write(&torrent, torrent_file("Old Place (1990).mkv", &content)).unwrap();
    let seed_out = dir.path().join("seed");
    std::fs::create_dir_all(&seed_out).unwrap();
    std::fs::write(seed_out.join("Old Place (1990).mkv"), &content).unwrap();
    let seeder = client(&dir.path().join("seed-state"), &seed_out).await;
    seeder
        .add(TorrentAdd {
            source: torrent.display().to_string(),
            output_dir: seed_out,
            paused: false,
            peers: vec![],
        })
        .await
        .unwrap();
    let port = seeder.listen_port().unwrap();

    // The leecher's session already has the torrent, for an old folder.
    let old = dir.path().join("old");
    let chosen = dir.path().join("chosen");
    let leecher = client(&dir.path().join("leech-state"), &old).await;
    leecher
        .add(TorrentAdd {
            source: torrent.display().to_string(),
            output_dir: old.clone(),
            paused: true,
            peers: vec![SocketAddr::from(([127, 0, 0, 1], port))],
        })
        .await
        .unwrap();

    let db = Arc::new(Db::open_in_memory().unwrap());
    let engine = Engine::new(EngineConfig::default(), tokio::runtime::Handle::current()).unwrap();
    let m = Manager::new(
        db.clone(),
        engine,
        Some(leecher.clone()),
        tokio::runtime::Handle::current(),
        &old,
    )
    .unwrap();
    let rec = m
        .add(
            &torrent.display().to_string(),
            Some(chosen.to_str().unwrap()),
        )
        .unwrap();
    // Once the manager has (re)added it, the session saves into the chosen folder.
    let mut where_to = None;
    for _ in 0..100 {
        let r = db.download(rec.id).unwrap();
        assert_ne!(r.status, DownloadStatus::Failed, "{r:?}");
        let hash = r
            .resume
            .as_deref()
            .and_then(|j| serde_json::from_str::<serde_json::Value>(j).ok())
            .and_then(|v| v["infoHash"].as_str().map(str::to_string));
        if let Some(p) = hash
            .and_then(|h| leecher.progress(&h).ok())
            .and_then(|p| p.content_path)
        {
            where_to = Some(p);
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(where_to, Some(chosen.join("Old Place (1990).mkv")));
    seeder.stop().await;
    leecher.stop().await;
}

/// Starting a download whose torrent the session is still checking (a paused torrent with a
/// large file on disk) must not leave it paused for good. The session takes a resume during
/// the check without error but ignores it; the download then sat at "Running" with 0 bytes.
#[tokio::test(flavor = "multi_thread")]
async fn a_torrent_resumed_during_its_file_check_still_starts() {
    use ml_torrent::TorrentState;
    use sha1::{Digest, Sha1};
    if std::net::UdpSocket::bind("[::]:0").is_err() {
        eprintln!("skipped: this system has no IPv6 sockets");
        return;
    }
    // 256 MiB of ones, described piece by piece; the file on disk is sparse zeros, so the
    // check reads and hashes all of it and finds nothing.
    const LEN: u64 = 256 * 1024 * 1024;
    const PIECE_LEN: u64 = 1024 * 1024;
    let name = "Stalker (1979).mkv";
    let hash = Sha1::digest(vec![1u8; PIECE_LEN as usize]);
    let mut t = format!(
        "d4:infod6:lengthi{LEN}e4:name{}:{name}12:piece lengthi{PIECE_LEN}e6:pieces{}:",
        name.len(),
        (LEN / PIECE_LEN) * 20
    )
    .into_bytes();
    for _ in 0..LEN / PIECE_LEN {
        t.extend_from_slice(&hash);
    }
    t.extend_from_slice(b"ee");
    let dir = tempfile::tempdir().unwrap();
    let torrent = dir.path().join("t.torrent");
    std::fs::write(&torrent, t).unwrap();
    let out = dir.path().join("dl");
    std::fs::create_dir_all(&out).unwrap();
    std::fs::File::create(out.join(name))
        .unwrap()
        .set_len(LEN)
        .unwrap();

    let c = client(&dir.path().join("state"), &out).await;
    let hash = c
        .add(TorrentAdd {
            source: torrent.display().to_string(),
            output_dir: out.clone(),
            paused: true,
            peers: vec![],
        })
        .await
        .unwrap();
    let checking = c.progress(&hash).unwrap().state == TorrentState::Initializing;

    let db = Arc::new(Db::open_in_memory().unwrap());
    let engine = Engine::new(EngineConfig::default(), tokio::runtime::Handle::current()).unwrap();
    let m = Manager::new(
        db.clone(),
        engine,
        Some(c.clone()),
        tokio::runtime::Handle::current(),
        &out,
    )
    .unwrap();
    let rec = m.add(&torrent.display().to_string(), None).unwrap();
    let mut state = TorrentState::Initializing;
    for _ in 0..1200 {
        state = c.progress(&hash).unwrap().state;
        if state == TorrentState::Live {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(
        state,
        TorrentState::Live,
        "checking when started: {checking}"
    );
    assert_eq!(db.download(rec.id).unwrap().status, DownloadStatus::Running);
    if !checking {
        eprintln!("note: the file check ended before the download started; race not exercised");
    }
    m.pause(rec.id).unwrap();
    wait_for(&db, rec.id, DownloadStatus::Paused).await;
    c.stop().await;
}
