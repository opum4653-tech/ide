use anyhow::Result;
use async_trait::async_trait;
use repomap::RepoIntelligence;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;

use crate::base::{Tool, ToolContext};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct GrepInput {
    pub pattern: String,
    #[serde(default)]
    pub max_matches: Option<usize>,
}

pub struct GrepTool;

#[async_trait]
impl Tool for GrepTool {
    fn name(&self) -> &str {
        "grep_search"
    }
    fn description(&self) -> &str {
        "Fast ripgrep search across workspace files respecting .gitignore."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(GrepInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: GrepInput = serde_json::from_value(input)?;
        let repo = RepoIntelligence::new(ctx.workspace_root.clone());
        let matches = repo.search_text(&args.pattern, args.max_matches.unwrap_or(80))?;
        let out: Vec<String> = matches
            .into_iter()
            .map(|m| format!("{}:{}: {}", m.path, m.line, m.text))
            .collect();
        Ok(if out.is_empty() {
            "No matches found.".to_string()
        } else {
            out.join("\n")
        })
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct SymbolsInput {
    pub path: String,
}

pub struct SymbolsTool;

#[async_trait]
impl Tool for SymbolsTool {
    fn name(&self) -> &str {
        "file_symbols"
    }
    fn description(&self) -> &str {
        "Extract functions, structs, classes, and interfaces from a source file."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(SymbolsInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: SymbolsInput = serde_json::from_value(input)?;
        let path = security::ensure_within_workspace(&ctx.workspace_root, std::path::Path::new(&args.path))?;
        let text = tokio::fs::read_to_string(&path).await?;
        let tags = repomap::ast::extract_symbols(&path, &text);
        let lines: Vec<String> = tags
            .into_iter()
            .map(|t| format!("L{}: {} {} — {}", t.line, t.kind, t.name, t.signature))
            .collect();
        Ok(lines.join("\n"))
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RelevantContextInput {
    pub query: String,
    #[serde(default)]
    pub top_k: Option<usize>,
}

pub struct RelevantContextTool;

#[async_trait]
impl Tool for RelevantContextTool {
    fn name(&self) -> &str {
        "relevant_context"
    }
    fn description(&self) -> &str {
        "Search and rerank the most relevant code snippets with enclosing scopes (compressed LOI view)."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(RelevantContextInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: RelevantContextInput = serde_json::from_value(input)?;
        let repo = RepoIntelligence::new(ctx.workspace_root.clone());
        let first_term = args
            .query
            .split(|c: char| !c.is_alphanumeric() && c != '_')
            .find(|s| s.len() >= 3)
            .unwrap_or(&args.query);

        let matches = repo.search_text(first_term, 60)?;
        if matches.is_empty() {
            return Ok("No relevant context found.".to_string());
        }

        let mut by_file: std::collections::HashMap<String, Vec<usize>> = std::collections::HashMap::new();
        for m in matches {
            by_file.entry(m.path).or_default().push(m.line as usize);
        }

        let mut snippets = Vec::new();
        for (rel_path, lois) in by_file {
            let full = ctx.workspace_root.join(&rel_path);
            if let Ok(content) = tokio::fs::read_to_string(&full).await {
                let compressed = repomap::context::render_loi_context(&content, &lois, 3);
                if !compressed.is_empty() {
                    let start_line = lois.iter().copied().min().unwrap_or(1);
                    let end_line = lois.iter().copied().max().unwrap_or(start_line);
                    snippets.push(repomap::rerank::RankedSnippet {
                        path: rel_path,
                        start_line,
                        end_line,
                        content: compressed,
                        score: 0.0,
                    });
                }
            }
        }

        let ranked = repomap::rerank::rerank_snippets(&args.query, snippets, args.top_k.unwrap_or(5));
        let formatted: Vec<String> = ranked
            .into_iter()
            .map(|s| format!("=== {} (score: {:.2}) ===\n{}", s.path, s.score, s.content))
            .collect();
        Ok(formatted.join("\n\n"))
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct FindFilesInput {
    pub query: String,
    #[serde(default)]
    pub limit: Option<usize>,
}

pub struct FindFilesTool;

#[async_trait]
impl Tool for FindFilesTool {
    fn name(&self) -> &str {
        "find_files"
    }
    fn description(&self) -> &str {
        "Find workspace file paths matching a partial name or path substring."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(FindFilesInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: FindFilesInput = serde_json::from_value(input)?;
        let q = args.query.to_ascii_lowercase();
        let repo = RepoIntelligence::new(ctx.workspace_root.clone());
        let all = repo.list_files(2000);
        let limit = args.limit.unwrap_or(40);
        let matches: Vec<String> = all
            .into_iter()
            .filter_map(|p| {
                let rel = p
                    .strip_prefix(&ctx.workspace_root)
                    .unwrap_or(&p)
                    .to_string_lossy()
                    .replace('\\', "/");
                if rel.to_ascii_lowercase().contains(&q) {
                    Some(rel)
                } else {
                    None
                }
            })
            .take(limit)
            .collect();
        Ok(if matches.is_empty() {
            "No matching files found.".to_string()
        } else {
            matches.join("\n")
        })
    }
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct FileScopesInput {
    pub path: String,
    #[serde(default)]
    pub max_blocks: Option<usize>,
}

pub struct FileScopesTool;

#[async_trait]
impl Tool for FileScopesTool {
    fn name(&self) -> &str {
        "file_scopes"
    }
    fn description(&self) -> &str {
        "Extract brace-balanced declaration scope blocks (functions, structs, classes) with line ranges."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(FileScopesInput)).unwrap_or_default()
    }
    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: FileScopesInput = serde_json::from_value(input)?;
        let path = security::ensure_within_workspace(&ctx.workspace_root, std::path::Path::new(&args.path))?;
        let text = tokio::fs::read_to_string(&path).await?;
        let blocks = repomap::scope::extract_scope_blocks(&text, args.max_blocks.unwrap_or(30));
        let lines: Vec<String> = blocks
            .into_iter()
            .map(|b| format!("L{}-L{}: {} {}", b.start_line, b.end_line, b.kind, b.name))
            .collect();
        Ok(lines.join("\n"))
    }
}
