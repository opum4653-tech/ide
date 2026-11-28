use std::path::{Path, PathBuf};

use anyhow::Result;
use chrono::{DateTime, Utc};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotEntry {
    pub id: String,
    pub path: PathBuf,
    pub existed: bool,
    pub sha256: Option<String>,
    pub backup_path: Option<PathBuf>,
    pub created_at: DateTime<Utc>,
}

pub struct RewindManager {
    snapshots_dir: PathBuf,
    entries: Mutex<Vec<SnapshotEntry>>,
}

impl RewindManager {
    pub fn new(snapshots_dir: PathBuf) -> Result<Self> {
        std::fs::create_dir_all(&snapshots_dir)?;
        Ok(Self {
            snapshots_dir,
            entries: Mutex::new(Vec::new()),
        })
    }

    pub fn capture_before_write(&self, target: &Path) -> Result<SnapshotEntry> {
        let existed = target.exists();
        let (sha256, backup_path) = if existed {
            let bytes = std::fs::read(target)?;
            let mut hasher = Sha256::new();
            hasher.update(&bytes);
            let hash = hex::encode(hasher.finalize());
            let backup = self.snapshots_dir.join(format!("{hash}.bak"));
            if !backup.exists() {
                std::fs::write(&backup, &bytes)?;
            }
            (Some(hash), Some(backup))
        } else {
            (None, None)
        };

        let entry = SnapshotEntry {
            id: uuid::Uuid::new_v4().to_string(),
            path: target.to_path_buf(),
            existed,
            sha256,
            backup_path,
            created_at: Utc::now(),
        };
        self.entries.lock().push(entry.clone());
        Ok(entry)
    }

    pub fn restore_snapshot(&self, snapshot_id: &str) -> Result<PathBuf> {
        let entry = {
            let guard = self.entries.lock();
            guard
                .iter()
                .find(|e| e.id == snapshot_id)
                .cloned()
                .ok_or_else(|| anyhow::anyhow!("snapshot not found: {snapshot_id}"))?
        };
        if entry.existed {
            if let Some(ref backup) = entry.backup_path {
                let bytes = std::fs::read(backup)?;
                if let Some(parent) = entry.path.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                std::fs::write(&entry.path, bytes)?;
            }
        } else if entry.path.exists() {
            std::fs::remove_file(&entry.path)?;
        }
        Ok(entry.path)
    }

    pub fn list(&self) -> Vec<SnapshotEntry> {
        self.entries.lock().clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn captures_and_restores_file_snapshot() {
        let base = std::env::temp_dir().join(format!("rewind-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&base).unwrap();
        let file = base.join("sample.txt");
        std::fs::write(&file, "before").unwrap();

        let mgr = RewindManager::new(base.join("snaps")).unwrap();
        let snap = mgr.capture_before_write(&file).unwrap();
        std::fs::write(&file, "after").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "after");

        mgr.restore_snapshot(&snap.id).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "before");
        let _ = std::fs::remove_dir_all(&base);
    }
}
