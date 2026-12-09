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
    use sha1::{Digest, Sha1};
    let mut pieces = Vec::new();
    for chunk in content.chunks(PIECE) {
        pieces.extend_from_slice(&Sha1::digest(chunk));
    }
    let mut t = format!(
        "d4:infod6:lengthi{}e4:name{}:{name}",
        content.len(),
        name.len()
    )
    .into_bytes();
    t.extend_from_slice(format!("12:piece lengthi{PIECE}e6:pieces{}:", pieces.len()).as_bytes());
    t.extend_from_slice(&pieces);
    t.extend_from_slice(b"ee");
    t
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
    // The torrent library needs IPv6 sockets; some containers have none.
    if std::net::UdpSocket::bind("[::]:0").is_err() {
        eprintln!("skipped: this system has no IPv6 sockets");
        return;
    }
    let content: Vec<u8> = (0..700_000).map(|i| (i % 241) as u8).collect();
    let dir = tempfile::tempdir().unwrap();
    let torrent = dir.path().join("t.torrent");
    std::fs::write(&torrent, torrent_file("Alien (1979).mkv", &content)).unwrap();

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
    let _ = hash;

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
