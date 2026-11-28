use std::path::PathBuf;
use std::sync::Arc;

use anyhow::Result;
use async_trait::async_trait;
use memory::{EpisodicStore, RewindManager, SemanticMemory};
use protocol::{ApprovalKind, ToolDefinition};
use security::PathLocker;
use serde_json::Value;
use tokio_util::sync::CancellationToken;

#[derive(Clone)]
pub struct ToolContext {
    pub workspace_root: PathBuf,
    pub rewind: Arc<RewindManager>,
    pub locker: Arc<PathLocker>,
    pub episodic: Option<Arc<EpisodicStore>>,
    pub semantic: Option<Arc<SemanticMemory>>,
    pub cancel: CancellationToken,
}

#[async_trait]
pub trait Tool: Send + Sync {
    fn name(&self) -> &str;
    fn description(&self) -> &str;
    fn input_schema(&self) -> Value;
    fn read_only(&self) -> bool {
        false
    }
    fn approval_kind(&self) -> Option<ApprovalKind> {
        None
    }

    fn definition(&self) -> ToolDefinition {
        ToolDefinition {
            name: self.name().to_string(),
            description: self.description().to_string(),
            input_schema: self.input_schema(),
            read_only: self.read_only(),
        }
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String>;
}
