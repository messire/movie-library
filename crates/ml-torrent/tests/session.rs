//! Offline tests: a seeding session and a downloading one talking over localhost.

use std::net::SocketAddr;
use std::path::Path;
use std::time::Duration;

use ml_torrent::{TorrentAdd, TorrentClient, TorrentConfig, TorrentState};
use sha1::{Digest, Sha1};

const PIECE: usize = 32 * 1024;

fn data(size: usize) -> Vec<u8> {
    (0..size)
        .map(|i| ((i * 17 + i / 101) % 249) as u8)
        .collect()
}

/// A single-file `.torrent` (bencoded by hand), without trackers.
fn torrent_file(name: &str, content: &[u8]) -> Vec<u8> {
    let mut pieces = Vec::new();
    for chunk in content.chunks(PIECE) {
        pieces.extend_from_slice(&Sha1::digest(chunk));
    }
    let mut info = Vec::new();
    info.extend_from_slice(
        format!("d6:lengthi{}e4:name{}:{}", content.len(), name.len(), name).as_bytes(),
    );
    info.extend_from_slice(format!("12:piece lengthi{PIECE}e6:pieces{}:", pieces.len()).as_bytes());
    info.extend_from_slice(&pieces);
    info.push(b'e');
    let mut t = b"d4:info".to_vec();
    t.extend_from_slice(&info);
    t.push(b'e');
    t
}

/// The torrent library needs IPv6 sockets (its tracker client binds `[::]`). Windows, macOS
/// and most Linux systems have them; some containers do not, and there these tests cannot run.
fn ipv6_available() -> bool {
    let ok = std::net::UdpSocket::bind("[::]:0").is_ok();
    if !ok {
        eprintln!("skipped: this system has no IPv6 sockets");
    }
    ok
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

async fn wait_finished(c: &TorrentClient, hash: &str) {
    for _ in 0..300 {
        let p = c.progress(hash).unwrap();
        if p.finished {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!("not finished: {:?}", c.progress(hash).unwrap());
}

#[tokio::test(flavor = "multi_thread")]
async fn transfers_between_two_sessions() {
    if !ipv6_available() {
        return;
    }
    let content = data(1024 * 1024 + 123);
    let dir = tempfile::tempdir().unwrap();
    let torrent = dir.path().join("movie.torrent");
    std::fs::write(&torrent, torrent_file("Movie (2001).mkv", &content)).unwrap();

    // Seeder: the file is already in its folder.
    let seed_out = dir.path().join("seed");
    std::fs::create_dir_all(&seed_out).unwrap();
    std::fs::write(seed_out.join("Movie (2001).mkv"), &content).unwrap();
    let seeder = client(&dir.path().join("seed-state"), &seed_out).await;
    let hash = seeder
        .add(TorrentAdd {
            source: torrent.display().to_string(),
            output_dir: seed_out.clone(),
            paused: false,
            peers: vec![],
        })
        .await
        .unwrap();
    wait_finished(&seeder, &hash).await;
    let port = seeder.listen_port().expect("listening");

    // Leecher: empty folder, told where the seeder is.
    let leech_out = dir.path().join("leech");
    let leecher = client(&dir.path().join("leech-state"), &leech_out).await;
    let same = leecher
        .add(TorrentAdd {
            source: torrent.display().to_string(),
            output_dir: leech_out.clone(),
            paused: false,
            peers: vec![SocketAddr::from(([127, 0, 0, 1], port))],
        })
        .await
        .unwrap();
    assert_eq!(same, hash);
    wait_finished(&leecher, &hash).await;

    let p = leecher.progress(&hash).unwrap();
    assert_eq!(p.name.as_deref(), Some("Movie (2001).mkv"));
    assert_eq!(
        (p.downloaded, p.total),
        (content.len() as u64, content.len() as u64)
    );
    assert_eq!(
        p.content_path.as_deref(),
        Some(leech_out.join("Movie (2001).mkv").as_path())
    );
    assert_eq!(
        std::fs::read(leech_out.join("Movie (2001).mkv")).unwrap(),
        content
    );

    // Adding again returns the same torrent; pause and resume work.
    let again = leecher
        .add(TorrentAdd {
            source: torrent.display().to_string(),
            output_dir: leech_out.clone(),
            paused: false,
            peers: vec![],
        })
        .await
        .unwrap();
    assert_eq!(again, hash);
    leecher.pause(&hash).await.unwrap();
    assert_eq!(leecher.progress(&hash).unwrap().state, TorrentState::Paused);
    leecher.resume(&hash).await.unwrap();

    leecher.remove(&hash, true).await.unwrap();
    assert!(!leecher.contains(&hash));
    assert!(!leech_out.join("Movie (2001).mkv").exists());

    seeder.stop().await;
    leecher.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn reports_bad_sources() {
    if !ipv6_available() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let c = client(&dir.path().join("state"), dir.path()).await;
    let r = c
        .add(TorrentAdd {
            source: dir.path().join("missing.torrent").display().to_string(),
            output_dir: dir.path().to_path_buf(),
            paused: false,
            peers: vec![],
        })
        .await;
    assert!(r.is_err());
    assert!(c.progress("not-a-hash").is_err());
    c.stop().await;
}
