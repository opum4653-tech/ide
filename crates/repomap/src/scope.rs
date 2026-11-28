use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScopeBlock {
    pub name: String,
    pub kind: String,
    pub start_line: usize,
    pub end_line: usize,
    pub body: String,
}

/// Extracts brace-balanced or indentation-balanced code blocks for semantic chunking.
pub fn extract_scope_blocks(content: &str, max_blocks: usize) -> Vec<ScopeBlock> {
    let lines: Vec<&str> = content.lines().collect();
    let mut blocks = Vec::new();
    let mut i = 0usize;

    while i < lines.len() && blocks.len() < max_blocks {
        let trimmed = lines[i].trim_start();
        if let Some((kind, name)) = parse_decl_header(trimmed) {
            let start = i;
            let mut depth = 0i32;
            let mut seen_brace = false;
            let mut end = i;

            for (offset, line) in lines[i..].iter().enumerate() {
                for ch in line.chars() {
                    if ch == '{' {
                        depth += 1;
                        seen_brace = true;
                    } else if ch == '}' {
                        depth -= 1;
                    }
                }
                end = i + offset;
                if seen_brace && depth <= 0 {
                    break;
                }
                if offset >= 120 {
                    break;
                }
            }

            blocks.push(ScopeBlock {
                name,
                kind,
                start_line: start + 1,
                end_line: end + 1,
                body: lines[start..=end].join("\n"),
            });
            i = end + 1;
            continue;
        }
        i += 1;
    }

    blocks
}

fn parse_decl_header(trimmed: &str) -> Option<(String, String)> {
    const KINDS: &[&str] = &[
        "pub async fn ",
        "async fn ",
        "pub fn ",
        "fn ",
        "pub struct ",
        "struct ",
        "pub enum ",
        "enum ",
        "pub trait ",
        "trait ",
        "impl ",
        "export async function ",
        "export function ",
        "function ",
        "export class ",
        "class ",
        "export interface ",
        "interface ",
    ];
    for prefix in KINDS {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            let name: String = rest
                .chars()
                .take_while(|c| c.is_alphanumeric() || *c == '_')
                .collect();
            if !name.is_empty() {
                return Some((prefix.trim().to_string(), name));
            }
        }
    }
    None
}
