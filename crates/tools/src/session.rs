use anyhow::{bail, Result};
use async_trait::async_trait;
use protocol::ApprovalKind;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;

use crate::base::{Tool, ToolContext};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SessionSearchInput {
    #[serde(default)]
    pub limit: Option<usize>,
}

pub struct SessionListTool;

#[async_trait]
impl Tool for SessionListTool {
    fn name(&self) -> &str {
        "session_list"
    }
    fn description(&self) -> &str {
        "List recent agent sessions from local episodic storage."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(SessionSearchInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let Some(ref episodic) = ctx.episodic else {
            bail!("episodic session store is not attached");
        };
        let args: SessionSearchInput =
            serde_json::from_value(input).unwrap_or(SessionSearchInput { limit: Some(20) });
        let items = episodic.list_sessions(args.limit.unwrap_or(20))?;
        Ok(if items.is_empty() {
            "No saved sessions.".to_string()
        } else {
            items
                .into_iter()
                .map(|(id, title, updated)| format!("{id} | {title} | {updated}"))
                .collect::<Vec<_>>()
                .join("\n")
        })
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RewindListInput {}

pub struct RewindListTool;

#[async_trait]
impl Tool for RewindListTool {
    fn name(&self) -> &str {
        "rewind_list"
    }
    fn description(&self) -> &str {
        "List file modification rewind snapshots captured in this session."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(RewindListInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, _input: Value) -> Result<String> {
        let list = ctx.rewind.list();
        Ok(serde_json::to_string_pretty(&list)?)
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RewindRestoreInput {
    pub snapshot_id: String,
}

pub struct RewindRestoreTool;

#[async_trait]
impl Tool for RewindRestoreTool {
    fn name(&self) -> &str {
        "rewind_restore"
    }
    fn description(&self) -> &str {
        "Restore a file to the exact state captured by a rewind snapshot ID."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(RewindRestoreInput)).unwrap_or_default()
    }
    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::FileWrite)
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: RewindRestoreInput = serde_json::from_value(input)?;
        let restored = ctx.rewind.restore_snapshot(&args.snapshot_id)?;
        Ok(format!("Restored snapshot {} -> {}", args.snapshot_id, restored.display()))
    }
}
