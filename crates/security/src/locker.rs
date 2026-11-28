use std::path::{Path, PathBuf};
use std::sync::Arc;

use dashmap::DashMap;
use tokio::sync::{Mutex, OwnedMutexGuard};

/// Per-path async lock registry so parallel agents/tools never mutate the same file concurrently.
#[derive(Default)]
pub struct PathLocker {
    locks: DashMap<PathBuf, Arc<Mutex<()>>>,
}

impl PathLocker {
    pub async fn lock_path(&self, path: &Path) -> OwnedMutexGuard<()> {
        let mutex = self
            .locks
            .entry(path.to_path_buf())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .value()
            .clone();
        mutex.lock_owned().await
    }
}
