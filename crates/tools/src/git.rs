use anyhow::Result;
use async_trait::async_trait;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;

use crate::base::{Tool, ToolContext};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct EmptyInput {}

pub struct GitStatusTool;

#[async_trait]
impl Tool for GitStatusTool {
    fn name(&self) -> &str {
        "git_status"
    }
    fn description(&self) -> &str {
        "Show current git branch and working tree status."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(EmptyInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }
    async fn execute(&self, ctx: &ToolContext, _input: Value) -> Result<String> {
        repomap::git::git_status(&ctx.workspace_root).await
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct GitDiffInput {
    #[serde(default)]
    pub staged: bool,
}

pub struct GitDiffTool;

#[async_trait]
impl Tool for GitDiffTool {
    fn name(&self) -> &str {
        "git_diff"
    }
    fn description(&self) -> &str {
        "Show git diff for unstaged or staged changes."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(GitDiffInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }
    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: GitDiffInput = serde_json::from_value(input).unwrap_or(GitDiffInput { staged: false });
        repomap::git::git_diff(&ctx.workspace_root, args.staged).await
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct GitLogInput {
    #[serde(default)]
    pub limit: Option<usize>,
}

pub struct GitLogTool;

#[async_trait]
impl Tool for GitLogTool {
    fn name(&self) -> &str {
        "git_log"
    }
    fn description(&self) -> &str {
        "Show recent git commits."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(GitLogInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }
    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: GitLogInput = serde_json::from_value(input).unwrap_or(GitLogInput { limit: Some(15) });
        repomap::git::git_log(&ctx.workspace_root, args.limit.unwrap_or(15)).await
    }
}
