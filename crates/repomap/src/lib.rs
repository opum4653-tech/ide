pub mod ast;
pub mod chunker;
pub mod context;
pub mod git;
pub mod graph;
pub mod lsp;
pub mod rerank;
pub mod scope;
pub mod search;
pub mod watcher;

use std::path::{Path, PathBuf};

use anyhow::Result;

pub struct RepoIntelligence {
    pub root: PathBuf,
}

impl RepoIntelligence {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn build_summary_map(&self, max_files: usize) -> Result<String> {
        graph::build_ranked_repomap(&self.root, max_files)
    }

    pub fn search_text(&self, pattern: &str, max_matches: usize) -> Result<Vec<search::SearchMatch>> {
        search::grep_workspace(&self.root, pattern, max_matches)
    }

    pub fn list_files(&self, limit: usize) -> Vec<PathBuf> {
        let mut out = Vec::new();
        for entry in ignore::WalkBuilder::new(&self.root).build().flatten() {
            if entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
                out.push(entry.into_path());
                if out.len() >= limit {
                    break;
                }
            }
        }
        out
    }

    pub fn extract_scopes(&self, content: &str, max_blocks: usize) -> Vec<scope::ScopeBlock> {
        scope::extract_scope_blocks(content, max_blocks)
    }

    pub fn root_path(&self) -> &Path {
        &self.root
    }
}
