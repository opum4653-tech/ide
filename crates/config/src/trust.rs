use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProjectTrust {
    Trusted,
    Restricted,
    Untrusted,
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct TrustStore {
    entries: HashMap<PathBuf, ProjectTrust>,
}

impl TrustStore {
    pub fn get(&self, workspace: &Path) -> ProjectTrust {
        self.entries
            .get(workspace)
            .copied()
            .unwrap_or(ProjectTrust::Restricted)
    }

    pub fn set(&mut self, workspace: PathBuf, trust: ProjectTrust) {
        self.entries.insert(workspace, trust);
    }
}
