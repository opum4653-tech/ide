use anyhow::Result;
use async_trait::async_trait;
use protocol::ApprovalKind;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;

use crate::base::{Tool, ToolContext};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct WorktreeCreateInput {
    pub dir: String,
    pub branch: String,
}

pub struct WorktreeCreateTool;

#[async_trait]
impl Tool for WorktreeCreateTool {
    fn name(&self) -> &str {
        "worktree_create"
    }
    fn description(&self) -> &str {
        "Create an isolated git worktree for parallel coding without touching the main working tree."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(WorktreeCreateInput)).unwrap_or_default()
    }
    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::ShellExec)
    }
    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: WorktreeCreateInput = serde_json::from_value(input)?;
        let wt = security::ensure_within_workspace(&ctx.workspace_root, std::path::Path::new(&args.dir))?;
        repomap::git::create_worktree(&ctx.workspace_root, &wt, &args.branch).await
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct WorktreeRemoveInput {
    pub dir: String,
}

pub struct WorktreeRemoveTool;

#[async_trait]
impl Tool for WorktreeRemoveTool {
    fn name(&self) -> &str {
        "worktree_remove"
    }
    fn description(&self) -> &str {
        "Remove a temporary git worktree after merging or completing work."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(WorktreeRemoveInput)).unwrap_or_default()
    }
    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::ShellExec)
    }
    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: WorktreeRemoveInput = serde_json::from_value(input)?;
        let wt = security::ensure_within_workspace(&ctx.workspace_root, std::path::Path::new(&args.dir))?;
        repomap::git::remove_worktree(&ctx.workspace_root, &wt).await
    }
}
