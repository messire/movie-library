use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

/// A token bucket: at most `limit` bytes per second, with up to one second of burst.
/// The limit can change while downloads run; `0` means unlimited.
#[derive(Debug)]
pub struct RateLimiter {
    limit: AtomicU64,
    state: Mutex<(f64, Instant)>,
}

impl RateLimiter {
    #[must_use]
    pub fn new(bytes_per_sec: u64) -> Self {
        Self {
            limit: AtomicU64::new(bytes_per_sec),
            state: Mutex::new((bytes_per_sec as f64, Instant::now())),
        }
    }

    pub fn set_limit(&self, bytes_per_sec: u64) {
        self.limit.store(bytes_per_sec, Ordering::Relaxed);
    }

    #[must_use]
    pub fn limit(&self) -> u64 {
        self.limit.load(Ordering::Relaxed)
    }

    /// Waits until `n` bytes may pass.
    pub async fn acquire(&self, n: u64) {
        let limit = self.limit();
        if limit == 0 || n == 0 {
            return;
        }
        let wait = {
            let mut s = self
                .state
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let now = Instant::now();
            let rate = limit as f64;
            s.0 = (s.0 + now.duration_since(s.1).as_secs_f64() * rate).min(rate);
            s.1 = now;
            s.0 -= n as f64;
            if s.0 < 0.0 { -s.0 / rate } else { 0.0 }
        };
        // Sleep off the whole debt, in short steps so a raised or removed limit
        // takes effect quickly.
        let deadline = Instant::now() + Duration::from_secs_f64(wait);
        loop {
            let now = Instant::now();
            if now >= deadline || self.limit() == 0 {
                return;
            }
            tokio::time::sleep((deadline - now).min(Duration::from_millis(500))).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn unlimited_does_not_wait() {
        let l = RateLimiter::new(0);
        let t = Instant::now();
        l.acquire(1 << 30).await;
        assert!(t.elapsed() < Duration::from_millis(50));
    }

    #[tokio::test]
    async fn limits_throughput() {
        let l = RateLimiter::new(100_000);
        let t = Instant::now();
        // The first 100 KB are the burst; the next 50 KB take about half a second.
        for _ in 0..15 {
            l.acquire(10_000).await;
        }
        let e = t.elapsed();
        assert!(e >= Duration::from_millis(400), "{e:?}");
        assert!(e < Duration::from_millis(1500), "{e:?}");
    }
}
