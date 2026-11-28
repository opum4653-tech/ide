use anyhow::{bail, Result};
use async_trait::async_trait;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;

use crate::base::{Tool, ToolContext};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct MemorySaveInput {
    pub key: String,
    pub content: String,
    #[serde(default)]
    pub scope: Option<String>,
}

pub struct MemorySaveTool;

#[async_trait]
impl Tool for MemorySaveTool {
    fn name(&self) -> &str {
        "memory_save"
    }
    fn description(&self) -> &str {
        "Persist one durable fact, convention, or user preference ('global' or workspace scope)."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(MemorySaveInput)).unwrap_or_default()
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let Some(ref semantic) = ctx.semantic else {
            bail!("semantic memory store is not attached");
        };
        let args: MemorySaveInput = serde_json::from_value(input)?;
        let scope = match args.scope.as_deref() {
            Some("global") | Some("user") => "global".to_string(),
            _ => ctx.workspace_root.to_string_lossy().to_string(),
        };
        semantic.upsert(&args.key, &scope, &args.content)?;
        Ok(format!("Saved memory '{}' (scope={})", args.key, scope))
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct MemoryRecallInput {
    #[serde(default)]
    pub limit: Option<usize>,
}

pub struct MemoryRecallTool;

#[async_trait]
impl Tool for MemoryRecallTool {
    fn name(&self) -> &str {
        "memory_recall"
    }
    fn description(&self) -> &str {
        "Recall saved durable facts and preferences for the current workspace and global scope."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(MemoryRecallInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let Some(ref semantic) = ctx.semantic else {
            bail!("semantic memory store is not attached");
        };
        let args: MemoryRecallInput =
            serde_json::from_value(input).unwrap_or(MemoryRecallInput { limit: Some(15) });
        let scope = ctx.workspace_root.to_string_lossy();
        let hits = semantic.load_relevant(&scope, args.limit.unwrap_or(15))?;
        Ok(if hits.is_empty() {
            "No saved memories found.".to_string()
        } else {
            hits.into_iter()
                .map(|m| format!("- {m}"))
                .collect::<Vec<_>>()
                .join("\n")
        })
    }
}
