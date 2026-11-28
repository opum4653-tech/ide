use std::path::Path;

use anyhow::Result;
use grep_regex::RegexMatcher;
use grep_searcher::sinks::UTF8;
use grep_searcher::Searcher;
use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchMatch {
    pub path: String,
    pub line: u64,
    pub text: String,
}

/// In-process ripgrep search using `ignore` + `grep-searcher` + `grep-regex`.
pub fn grep_workspace(root: &Path, pattern: &str, max_matches: usize) -> Result<Vec<SearchMatch>> {
    let matcher = RegexMatcher::new(pattern)?;
    let mut searcher = Searcher::new();
    let mut results = Vec::new();

    for entry in WalkBuilder::new(root).build().flatten() {
        if !entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
            continue;
        }
        let path = entry.into_path();
        let rel = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let _ = searcher.search_path(
            &matcher,
            &path,
            UTF8(|line_num, line| {
                if results.len() < max_matches {
                    results.push(SearchMatch {
                        path: rel.clone(),
                        line: line_num,
                        text: line.trim_end().to_string(),
                    });
                }
                Ok(results.len() < max_matches)
            }),
        );
        if results.len() >= max_matches {
            break;
        }
    }

    Ok(results)
}
