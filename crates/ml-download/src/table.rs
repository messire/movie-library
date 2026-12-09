//! The segment table: which ranges of the file are written, claimed, or free, and work
//! stealing between connections.

use std::sync::{Mutex, MutexGuard};

use crate::SegmentState;

/// Split points are aligned to this, so writes stay aligned to disk blocks.
const ALIGN: u64 = 64 * 1024;

#[derive(Debug, Clone)]
struct Seg {
    start: u64,
    /// Bytes `[start, pos)` are on disk.
    pos: u64,
    /// Bytes `[pos, reserved)` are being written by the owner right now.
    reserved: u64,
    /// The owner stops at `end`; a stealer may lower it.
    end: u64,
    owned: bool,
}

#[derive(Debug)]
pub(crate) struct Table {
    segs: Mutex<Vec<Seg>>,
    min_split: u64,
}

impl Table {
    pub(crate) fn new(segments: &[SegmentState], min_split: u64) -> Self {
        let segs = segments
            .iter()
            .map(|s| Seg {
                start: s.start,
                pos: s.pos,
                reserved: s.pos,
                end: s.end,
                owned: false,
            })
            .collect();
        Self {
            segs: Mutex::new(segs),
            min_split: min_split.max(ALIGN),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Vec<Seg>> {
        self.segs
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Takes ownership of a given segment (the one the first response is streaming).
    pub(crate) fn own(&self, idx: usize) {
        self.lock()[idx].owned = true;
    }

    /// Finds work for an idle connection: a free unfinished segment, or else the second half
    /// of the largest remaining one. Returns the segment index, now owned by the caller.
    pub(crate) fn take_work(&self) -> Option<usize> {
        let mut segs = self.lock();
        if let Some(i) = segs.iter().position(|s| !s.owned && s.reserved < s.end) {
            segs[i].owned = true;
            return Some(i);
        }
        let (victim, remaining) = segs
            .iter()
            .enumerate()
            .filter(|(_, s)| s.owned)
            .map(|(i, s)| (i, s.end - s.reserved))
            .max_by_key(|&(_, r)| r)?;
        if remaining < 2 * self.min_split {
            return None;
        }
        let v = &segs[victim];
        let mut mid = v.reserved + remaining / 2;
        mid -= mid % ALIGN;
        if mid <= v.reserved || mid >= v.end {
            return None;
        }
        let old_end = v.end;
        segs[victim].end = mid;
        segs.push(Seg {
            start: mid,
            pos: mid,
            reserved: mid,
            end: old_end,
            owned: true,
        });
        Some(segs.len() - 1)
    }

    /// Where the owner of `idx` should continue, and where it must stop.
    pub(crate) fn range(&self, idx: usize) -> (u64, u64) {
        let s = &self.lock()[idx];
        (s.reserved, s.end)
    }

    /// Reserves up to `want` bytes of `idx` for writing. Returns the file offset and the
    /// number of bytes to write; `0` bytes means the segment is finished (or was split).
    pub(crate) fn claim(&self, idx: usize, want: u64) -> (u64, u64) {
        let mut segs = self.lock();
        let s = &mut segs[idx];
        let n = want.min(s.end.saturating_sub(s.reserved));
        let offset = s.reserved;
        s.reserved += n;
        (offset, n)
    }

    /// Marks claimed bytes as written.
    pub(crate) fn commit(&self, idx: usize, n: u64) {
        let mut segs = self.lock();
        let s = &mut segs[idx];
        s.pos = (s.pos + n).min(s.reserved);
    }

    /// Forgets unwritten claims of `idx` (after a failed write or request), keeping ownership.
    pub(crate) fn rewind(&self, idx: usize) {
        let mut segs = self.lock();
        segs[idx].reserved = segs[idx].pos;
    }

    /// Gives the segment up so another connection can take it.
    pub(crate) fn release(&self, idx: usize) {
        let mut segs = self.lock();
        let s = &mut segs[idx];
        s.reserved = s.pos;
        s.owned = false;
    }

    pub(crate) fn is_done(&self) -> bool {
        self.lock().iter().all(|s| s.pos >= s.end)
    }

    pub(crate) fn downloaded(&self) -> u64 {
        self.lock().iter().map(|s| s.pos - s.start).sum()
    }

    /// The written state, for resuming. Finished neighbours are merged to keep it short.
    pub(crate) fn snapshot(&self) -> Vec<SegmentState> {
        let mut segs: Vec<SegmentState> = self
            .lock()
            .iter()
            .map(|s| SegmentState {
                start: s.start,
                pos: s.pos,
                end: s.end,
            })
            .filter(|s| s.end > s.start)
            .collect();
        segs.sort_by_key(|s| s.start);
        let mut merged: Vec<SegmentState> = Vec::with_capacity(segs.len());
        for s in segs {
            match merged.last_mut() {
                Some(last) if last.pos == last.end && last.end == s.start => {
                    last.end = s.end;
                    last.pos = s.pos;
                }
                _ => merged.push(s),
            }
        }
        merged
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIB: u64 = 1024 * 1024;

    fn whole(total: u64) -> Table {
        Table::new(
            &[SegmentState {
                start: 0,
                pos: 0,
                end: total,
            }],
            MIB,
        )
    }

    #[test]
    fn idle_connections_split_the_largest_remaining_range() {
        let t = whole(16 * MIB);
        let a = t.take_work().unwrap();
        assert_eq!(t.range(a), (0, 16 * MIB));
        let b = t.take_work().unwrap();
        assert_eq!(t.range(a), (0, 8 * MIB));
        assert_eq!(t.range(b), (8 * MIB, 16 * MIB));
        // Two equal halves: the third connection splits one of them.
        let c = t.take_work().unwrap();
        let (c_start, c_end) = t.range(c);
        assert_eq!(c_end - c_start, 4 * MIB);
        assert!(c_start == 4 * MIB || c_start == 12 * MIB);
    }

    #[test]
    fn splits_after_written_and_claimed_bytes() {
        let t = whole(8 * MIB);
        let a = t.take_work().unwrap();
        let (off, n) = t.claim(a, 3 * MIB);
        assert_eq!((off, n), (0, 3 * MIB));
        // In flight: a stealer must not take bytes the owner is writing.
        let b = t.take_work().unwrap();
        let (b_start, _) = t.range(b);
        assert!(b_start >= 3 * MIB);
        assert_eq!(b_start % ALIGN, 0);
        t.commit(a, n);
        assert_eq!(t.downloaded(), 3 * MIB);
    }

    #[test]
    fn small_remainders_are_not_split() {
        let t = whole(MIB + 1);
        let _a = t.take_work().unwrap();
        assert!(t.take_work().is_none());
    }

    #[test]
    fn claims_stop_at_a_lowered_end() {
        let t = whole(8 * MIB);
        let a = t.take_work().unwrap();
        let _b = t.take_work().unwrap();
        let (_, n) = t.claim(a, 100 * MIB);
        assert_eq!(n, 4 * MIB);
        t.commit(a, n);
        assert_eq!(t.claim(a, 1), (4 * MIB, 0));
    }

    #[test]
    fn released_segments_are_taken_first() {
        let t = whole(8 * MIB);
        let a = t.take_work().unwrap();
        let (_, n) = t.claim(a, MIB);
        t.commit(a, n);
        t.claim(a, MIB); // claimed but never written
        t.release(a);
        let again = t.take_work().unwrap();
        assert_eq!(again, a);
        assert_eq!(t.range(a), (MIB, 8 * MIB));
    }

    #[test]
    fn snapshot_merges_finished_neighbours_and_resumes() {
        let t = whole(8 * MIB);
        let a = t.take_work().unwrap();
        let b = t.take_work().unwrap();
        let (_, n) = t.claim(a, 4 * MIB);
        t.commit(a, n);
        let (_, n) = t.claim(b, MIB);
        t.commit(b, n);
        let snap = t.snapshot();
        assert_eq!(
            snap,
            [SegmentState {
                start: 0,
                pos: 5 * MIB,
                end: 8 * MIB
            }]
        );

        let resumed = Table::new(&snap, MIB);
        assert_eq!(resumed.downloaded(), 5 * MIB);
        let w = resumed.take_work().unwrap();
        assert_eq!(resumed.range(w), (5 * MIB, 8 * MIB));
        assert!(!resumed.is_done());
    }
}
