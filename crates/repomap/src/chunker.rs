use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodeChunk {
    pub start_line: usize,
    pub end_line: usize,
    pub text: String,
}

/// Splits source files into bounded line chunks without breaking small blocks.
pub fn chunk_lines(content: &str, max_lines: usize, overlap: usize) -> Vec<CodeChunk> {
    let lines: Vec<&str> = content.lines().collect();
    if lines.is_empty() {
        return Vec::new();
    }
    let step = max_lines.saturating_sub(overlap).max(1);
    let mut chunks = Vec::new();
    let mut idx = 0usize;
    while idx < lines.len() {
        let end = (idx + max_lines).min(lines.len());
        chunks.push(CodeChunk {
            start_line: idx + 1,
            end_line: end,
            text: lines[idx..end].join("\n"),
        });
        if end == lines.len() {
            break;
        }
        idx += step;
    }
    chunks
}
