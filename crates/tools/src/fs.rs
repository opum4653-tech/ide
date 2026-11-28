use anyhow::{bail, Context, Result};
use async_trait::async_trait;
use protocol::ApprovalKind;
use repomap::RepoIntelligence;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;

use crate::base::{Tool, ToolContext};
use crate::truncator::truncate_output;

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ReadFileInput {
    pub path: String,
    #[serde(default)]
    pub start_line: Option<usize>,
    #[serde(default)]
    pub end_line: Option<usize>,
}

pub struct ReadFileTool;

#[async_trait]
impl Tool for ReadFileTool {
    fn name(&self) -> &str {
        "read_file"
    }
    fn description(&self) -> &str {
        "Read a file within the workspace, optionally by 1-based inclusive line range."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(ReadFileInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: ReadFileInput = serde_json::from_value(input)?;
        let path = security::ensure_within_workspace(&ctx.workspace_root, std::path::Path::new(&args.path))?;
        let text = tokio::fs::read_to_string(&path)
            .await
            .with_context(|| format!("failed to read {}", path.display()))?;
        let lines: Vec<&str> = text.lines().collect();
        let start = args.start_line.unwrap_or(1).max(1);
        let end = args.end_line.unwrap_or(lines.len()).min(lines.len());
        if start > end && !lines.is_empty() {
            return Ok(String::new());
        }
        let slice = if lines.is_empty() {
            String::new()
        } else {
            lines[start - 1..end]
                .iter()
                .enumerate()
                .map(|(i, l)| format!("{}: {}", start + i, l))
                .collect::<Vec<_>>()
                .join("\n")
        };
        Ok(truncate_output(&slice, 24_000))
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct WriteFileInput {
    pub path: String,
    pub content: String,
}

pub struct WriteFileTool;

#[async_trait]
impl Tool for WriteFileTool {
    fn name(&self) -> &str {
        "write_file"
    }
    fn description(&self) -> &str {
        "Write or overwrite a file in the workspace (captures a rewind snapshot first)."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(WriteFileInput)).unwrap_or_default()
    }
    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::FileWrite)
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: WriteFileInput = serde_json::from_value(input)?;
        let path = security::ensure_within_workspace(&ctx.workspace_root, std::path::Path::new(&args.path))?;
        let _guard = ctx.locker.lock_path(&path).await;
        let snap = ctx.rewind.capture_before_write(&path)?;
        if let Some(parent) = path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        tokio::fs::write(&path, args.content.as_bytes()).await?;
        Ok(format!("Wrote {} (snapshot_id={})", path.display(), snap.id))
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct EditFileInput {
    pub path: String,
    pub target: String,
    pub replacement: String,
}

pub struct EditFileTool;

#[async_trait]
impl Tool for EditFileTool {
    fn name(&self) -> &str {
        "edit_file"
    }
    fn description(&self) -> &str {
        "Replace an exact target text block inside a workspace file."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(EditFileInput)).unwrap_or_default()
    }
    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::FileWrite)
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: EditFileInput = serde_json::from_value(input)?;
        let path = security::ensure_within_workspace(&ctx.workspace_root, std::path::Path::new(&args.path))?;
        let _guard = ctx.locker.lock_path(&path).await;
        let raw = tokio::fs::read_to_string(&path).await?;
        if !raw.contains(&args.target) {
            bail!("target block not found in {}", path.display());
        }
        let snap = ctx.rewind.capture_before_write(&path)?;
        let updated = raw.replacen(&args.target, &args.replacement, 1);
        tokio::fs::write(&path, updated.as_bytes()).await?;
        Ok(format!("Edited {} (snapshot_id={})", path.display(), snap.id))
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ListFilesInput {
    #[serde(default)]
    pub limit: Option<usize>,
}

pub struct ListFilesTool;

#[async_trait]
impl Tool for ListFilesTool {
    fn name(&self) -> &str {
        "list_files"
    }
    fn description(&self) -> &str {
        "List files in the workspace respecting .gitignore."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(ListFilesInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: ListFilesInput = serde_json::from_value(input).unwrap_or(ListFilesInput { limit: None });
        let repo = RepoIntelligence::new(ctx.workspace_root.clone());
        let files = repo.list_files(args.limit.unwrap_or(200));
        let lines: Vec<String> = files
            .into_iter()
            .map(|p| {
                p.strip_prefix(&ctx.workspace_root)
                    .unwrap_or(&p)
                    .to_string_lossy()
                    .replace('\\', "/")
            })
            .collect();
        Ok(lines.join("\n"))
    }
}
