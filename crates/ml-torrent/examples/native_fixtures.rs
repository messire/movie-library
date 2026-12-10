//! Local fixtures for the native end-to-end check (`app/e2e/native.cjs`), all on 127.0.0.1:
//! an HTTP file server (HEAD, Range), a deliberately slow file for pause/resume, a minimal HTTP
//! tracker and a torrent session seeding one file. Nothing leaves the machine.
//!
//! Usage: `cargo run -p ml-torrent --example native_fixtures -- <work dir>`
//! Prints one JSON line with the URLs and paths, then serves until the process is killed.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use ml_torrent::{TorrentAdd, TorrentClient, TorrentConfig};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const PIECE: usize = 32 * 1024;
const HTTP_NAME: &str = "Fixture Movie (2004).mkv";
const SLOW_NAME: &str = "Fixture Slow (2005).mkv";
const TORRENT_NAME: &str = "Fixture Torrent (2001).mkv";

fn content(len: usize, seed: u32) -> Vec<u8> {
    (0..len)
        .map(|i| ((i as u32).wrapping_mul(31).wrapping_add(seed) % 251) as u8)
        .collect()
}

fn torrent_file(name: &str, data: &[u8], announce: &str) -> Vec<u8> {
    use sha1::{Digest, Sha1};
    let mut pieces = Vec::new();
    for chunk in data.chunks(PIECE) {
        pieces.extend_from_slice(&Sha1::digest(chunk));
    }
    let mut t = format!(
        "d8:announce{}:{announce}4:infod6:lengthi{}e4:name{}:{name}",
        announce.len(),
        data.len(),
        name.len()
    )
    .into_bytes();
    t.extend_from_slice(format!("12:piece lengthi{PIECE}e6:pieces{}:", pieces.len()).as_bytes());
    t.extend_from_slice(&pieces);
    t.extend_from_slice(b"ee");
    t
}

struct Files {
    fast: Vec<u8>,
    slow: Vec<u8>,
    seed_port: u16,
}

#[tokio::main(flavor = "multi_thread")]
async fn main() {
    let work = std::env::args()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("ml-native-fixtures"));
    std::fs::create_dir_all(&work).unwrap();

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();

    // Torrent: the .torrent announces to our tracker, which names the local seeder as the peer.
    let torrent_data = content(3 * 1024 * 1024, 7);
    let seed_dir = work.join("seed");
    std::fs::create_dir_all(&seed_dir).unwrap();
    std::fs::write(seed_dir.join(TORRENT_NAME), &torrent_data).unwrap();
    let torrent_path = work.join("fixture.torrent");
    std::fs::write(
        &torrent_path,
        torrent_file(
            TORRENT_NAME,
            &torrent_data,
            &format!("http://127.0.0.1:{port}/announce"),
        ),
    )
    .unwrap();
    // The torrent library needs IPv6 sockets; without them only the HTTP fixtures run.
    let seed_port = match TorrentClient::start(TorrentConfig {
        state_dir: work.join("seed-state"),
        default_output: seed_dir.clone(),
        listen_port: None,
        dht: false,
    })
    .await
    {
        Ok(seeder) => {
            seeder
                .add(TorrentAdd {
                    source: torrent_path.display().to_string(),
                    output_dir: seed_dir,
                    paused: false,
                    peers: vec![],
                })
                .await
                .unwrap();
            let port = seeder.listen_port().unwrap();
            std::mem::forget(seeder); // seeds until the process is killed
            port
        }
        Err(e) => {
            eprintln!("no torrent seeder: {e}");
            0
        }
    };

    let files = Arc::new(Files {
        fast: content(8 * 1024 * 1024, 1),
        slow: content(24 * 1024 * 1024, 2),
        seed_port,
    });
    let enc = |s: &str| {
        s.replace(' ', "%20")
            .replace('(', "%28")
            .replace(')', "%29")
    };
    println!(
        "{{\"httpUrl\":\"http://127.0.0.1:{port}/files/{}\",\"httpName\":\"{HTTP_NAME}\",\"httpSize\":{},\"slowUrl\":\"http://127.0.0.1:{port}/slow/{}\",\"slowName\":\"{SLOW_NAME}\",\"torrentPath\":{},\"torrentName\":\"{TORRENT_NAME}\",\"torrentSize\":{},\"seedPort\":{seed_port}}}",
        enc(HTTP_NAME),
        files.fast.len(),
        enc(SLOW_NAME),
        json_str(&torrent_path),
        torrent_data.len(),
    );
    loop {
        let (conn, _) = listener.accept().await.unwrap();
        let files = files.clone();
        tokio::spawn(async move {
            let _ = serve(conn, &files).await;
        });
    }
}

fn json_str(p: &Path) -> String {
    format!(
        "\"{}\"",
        p.display()
            .to_string()
            .replace('\\', "\\\\")
            .replace('"', "\\\"")
    )
}

async fn serve(mut conn: TcpStream, files: &Files) -> std::io::Result<()> {
    loop {
        let mut buf = Vec::new();
        let mut byte = [0u8; 1];
        while !buf.ends_with(b"\r\n\r\n") {
            if conn.read(&mut byte).await? == 0 {
                return Ok(());
            }
            buf.push(byte[0]);
            if buf.len() > 16 * 1024 {
                return Ok(());
            }
        }
        let head = String::from_utf8_lossy(&buf).to_string();
        let mut lines = head.lines();
        let mut first = lines.next().unwrap_or("").split(' ');
        let (method, target) = (first.next().unwrap_or(""), first.next().unwrap_or(""));
        let range = lines.find_map(|l| {
            l.to_ascii_lowercase()
                .strip_prefix("range:")
                .map(|v| v.trim().to_string())
        });

        if target.starts_with("/announce") {
            let mut body = b"d8:intervali30e5:peers6:".to_vec();
            body.extend_from_slice(&[127, 0, 0, 1]);
            body.extend_from_slice(&files.seed_port.to_be_bytes());
            body.push(b'e');
            let h = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {}\r\n\r\n",
                body.len()
            );
            conn.write_all(h.as_bytes()).await?;
            conn.write_all(&body).await?;
            continue;
        }
        let (data, slow) = if target.starts_with("/files/") {
            (&files.fast, false)
        } else if target.starts_with("/slow/") {
            (&files.slow, true)
        } else {
            conn.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")
                .await?;
            continue;
        };
        let total = data.len();
        let (start, end, status) = match range.as_deref().and_then(|r| r.strip_prefix("bytes=")) {
            Some(r) => {
                let (a, b) = r.split_once('-').unwrap_or((r, ""));
                let a: usize = a.parse().unwrap_or(0);
                let b: usize = b
                    .parse()
                    .map(|b: usize| b.min(total - 1))
                    .unwrap_or(total - 1);
                (a, b, "206 Partial Content")
            }
            None => (0, total - 1, "200 OK"),
        };
        let mut h = format!(
            "HTTP/1.1 {status}\r\nAccept-Ranges: bytes\r\nContent-Type: video/x-matroska\r\nContent-Length: {}\r\n",
            end + 1 - start
        );
        if status.starts_with("206") {
            h.push_str(&format!("Content-Range: bytes {start}-{end}/{total}\r\n"));
        }
        h.push_str("\r\n");
        conn.write_all(h.as_bytes()).await?;
        if method == "HEAD" {
            continue;
        }
        let body = &data[start..=end];
        if slow {
            // About 256 KB/s per connection.
            for chunk in body.chunks(16 * 1024) {
                conn.write_all(chunk).await?;
                tokio::time::sleep(Duration::from_millis(60)).await;
            }
        } else {
            conn.write_all(body).await?;
        }
    }
}
