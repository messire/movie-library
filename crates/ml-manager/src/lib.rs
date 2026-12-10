//! Download manager: a queue with a limit on parallel downloads, state saved to the database
//! (so downloads survive a restart of the app), live speed, and a hook for finished files.

mod manager;
mod settings;
mod torrent;

pub use manager::{DownloadView, Manager, ManagerError, OnComplete};
pub use settings::DownloadSettings;
