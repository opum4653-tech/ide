use anyhow::{bail, Result};
use async_trait::async_trait;
use protocol::ApprovalKind;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;
use similar::TextDiff;

use crate::base::{Tool, ToolContext};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct PatchEdit {
    pub target: String,
    pub replacement: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ApplyPatchInput {
    pub path: String,
    pub edits: Vec<PatchEdit>,
}

pub struct ApplyPatchTool;

#[async_trait]
impl Tool for ApplyPatchTool {
    fn name(&self) -> &str {
        "apply_patch"
    }

    fn description(&self) -> &str {
        "Apply multiple search-and-replace edits to a file with whitespace-tolerant fallback and diff preview."
    }

    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(ApplyPatchInput)).unwrap_or_default()
    }

    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::FileWrite)
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: ApplyPatchInput = serde_json::from_value(input)?;
        let path = security::ensure_within_workspace(&ctx.workspace_root, std::path::Path::new(&args.path))?;
        let _guard = ctx.locker.lock_path(&path).await;
        let original = tokio::fs::read_to_string(&path).await?;
        let mut current = original.clone();

        for edit in &args.edits {
            if current.contains(&edit.target) {
                current = current.replacen(&edit.target, &edit.replacement, 1);
            } else if let Some(updated) = trimmed_line_replace(&current, &edit.target, &edit.replacement) {
                current = updated;
            } else {
                bail!("patch target not found in {}: {:?}", path.display(), edit.target.lines().next().unwrap_or(""));
            }
        }

        let snap = ctx.rewind.capture_before_write(&path)?;
        tokio::fs::write(&path, current.as_bytes()).await?;

        let diff = TextDiff::from_lines(&original, &current)
            .unified_diff()
            .header(&args.path, &args.path)
            .to_string();
        Ok(format!("Patched {} (snapshot_id={})\n{}", path.display(), snap.id, diff))
    }
}

fn trimmed_line_replace(source: &str, target: &str, replacement: &str) -> Option<String> {
    let src_lines: Vec<&str> = source.lines().collect();
    let tgt_lines: Vec<&str> = target.lines().map(|l| l.trim()).collect();
    if tgt_lines.is_empty() || tgt_lines.len() > src_lines.len() {
        return None;
    }
    for i in 0..=src_lines.len() - tgt_lines.len() {
        let matched = src_lines[i..i + tgt_lines.len()]
            .iter()
            .zip(tgt_lines.iter())
            .all(|(s, t)| s.trim() == *t);
        if matched {
            let mut out = Vec::with_capacity(src_lines.len());
            out.extend_from_slice(&src_lines[..i]);
            out.push(replacement);
            out.extend_from_slice(&src_lines[i + tgt_lines.len()..]);
            return Some(out.join("\n"));
        }
    }
    None
}
