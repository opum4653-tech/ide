use anyhow::{bail, Result};
use async_trait::async_trait;
use protocol::ApprovalKind;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::base::{Tool, ToolContext};
use crate::truncator::truncate_output;

fn short_line_hash(line: &str) -> String {
    let mut h = Sha256::new();
    h.update(line.as_bytes());
    hex::encode(h.finalize())[..6].to_string()
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct HashlineReadInput {
    pub path: String,
    #[serde(default)]
    pub start_line: Option<usize>,
    #[serde(default)]
    pub end_line: Option<usize>,
}

pub struct HashlineReadTool;

#[async_trait]
impl Tool for HashlineReadTool {
    fn name(&self) -> &str {
        "hashline_read"
    }
    fn description(&self) -> &str {
        "Read file lines annotated with deterministic 6-char line hashes for collision-safe editing."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(HashlineReadInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: HashlineReadInput = serde_json::from_value(input)?;
        let path = security::ensure_within_workspace(&ctx.workspace_root, std::path::Path::new(&args.path))?;
        let text = tokio::fs::read_to_string(&path).await?;
        let lines: Vec<&str> = text.lines().collect();
        if lines.is_empty() {
            return Ok(String::new());
        }
        let start = args.start_line.unwrap_or(1).max(1);
        let end = args.end_line.unwrap_or(lines.len()).min(lines.len());
        if start > end {
            return Ok(String::new());
        }
        let out: Vec<String> = lines[start - 1..end]
            .iter()
            .enumerate()
            .map(|(i, l)| format!("{}#{}: {}", start + i, short_line_hash(l), l))
            .collect();
        Ok(truncate_output(&out.join("\n"), 24_000))
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct HashlineEditInput {
    pub path: String,
    pub line: usize,
    pub expected_hash: String,
    pub replacement: String,
}

pub struct HashlineEditTool;

#[async_trait]
impl Tool for HashlineEditTool {
    fn name(&self) -> &str {
        "hashline_edit"
    }
    fn description(&self) -> &str {
        "Replace a specific line only if its content hash matches `expected_hash` (prevents stale overwrites)."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(HashlineEditInput)).unwrap_or_default()
    }
    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::FileWrite)
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: HashlineEditInput = serde_json::from_value(input)?;
        let path = security::ensure_within_workspace(&ctx.workspace_root, std::path::Path::new(&args.path))?;
        let _guard = ctx.locker.lock_path(&path).await;
        let text = tokio::fs::read_to_string(&path).await?;
        let mut lines: Vec<String> = text.lines().map(|l| l.to_string()).collect();
        if args.line == 0 || args.line > lines.len() {
            bail!("line {} out of bounds (1..={})", args.line, lines.len());
        }
        let actual_hash = short_line_hash(&lines[args.line - 1]);
        if actual_hash != args.expected_hash {
            bail!(
                "hash mismatch on line {}: expected '{}', actual '{}'",
                args.line,
                args.expected_hash,
                actual_hash
            );
        }
        let snap = ctx.rewind.capture_before_write(&path)?;
        lines[args.line - 1] = args.replacement;
        tokio::fs::write(&path, lines.join("\n").as_bytes()).await?;
        Ok(format!(
            "Updated {}:{} via verified hashline (snapshot_id={})",
            args.path, args.line, snap.id
        ))
    }
}
