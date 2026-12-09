//! Torrent client: magnet links and `.torrent` files, behind a small API of our own.
//!
//! The BitTorrent protocol itself (peers, DHT, trackers, piece verification) comes from the
//! `librqbit` library; this crate keeps the rest of the app independent of it.

mod client;

pub use client::{
    TorrentAdd, TorrentClient, TorrentConfig, TorrentError, TorrentProgress, TorrentState,
};
