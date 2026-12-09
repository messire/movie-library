/// Why a download stopped.
#[derive(Debug, Clone, thiserror::Error, PartialEq, Eq)]
pub enum DownloadError {
    #[error("invalid address: {0}")]
    InvalidUrl(String),
    #[error("server answered {status}")]
    Http { status: u16 },
    #[error("network error: {0}")]
    Network(String),
    #[error("disk error: {0}")]
    Io(String),
    #[error("the file changed on the server, the download has to start over")]
    Changed,
    #[error("the download was paused")]
    Paused,
    #[error("the download was cancelled")]
    Cancelled,
}

impl DownloadError {
    /// Errors worth retrying: network trouble, timeouts, `408`, `429` and `5xx`.
    #[must_use]
    pub fn is_transient(&self) -> bool {
        match self {
            Self::Network(_) => true,
            Self::Http { status } => matches!(status, 408 | 425 | 429 | 500..=599),
            _ => false,
        }
    }
}

impl From<std::io::Error> for DownloadError {
    fn from(e: std::io::Error) -> Self {
        Self::Io(e.to_string())
    }
}

impl From<reqwest::Error> for DownloadError {
    fn from(e: reqwest::Error) -> Self {
        match e.status() {
            Some(s) => Self::Http { status: s.as_u16() },
            None => Self::Network(e.to_string()),
        }
    }
}
