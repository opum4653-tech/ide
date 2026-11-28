use std::collections::BTreeSet;

/// Compresses a source file around lines of interest (LOIs), keeping enclosing
/// structural headers (fn/struct/impl/class/mod) and collapsing untouched gaps.
pub fn render_loi_context(content: &str, lois: &[usize], radius: usize) -> String {
    let lines: Vec<&str> = content.lines().collect();
    if lines.is_empty() || lois.is_empty() {
        return String::new();
    }

    let mut visible = BTreeSet::new();
    for &loi in lois {
        if loi == 0 || loi > lines.len() {
            continue;
        }
        let idx = loi - 1;
        let start = idx.saturating_sub(radius);
        let end = (idx + radius).min(lines.len() - 1);
        for i in start..=end {
            visible.insert(i);
        }
        // Walk upward to include nearest enclosing declaration header
        for up in (0..idx).rev() {
            let trimmed = lines[up].trim_start();
            if is_scope_header(trimmed) {
                visible.insert(up);
                break;
            }
        }
    }

    let mut out = Vec::new();
    let mut prev: Option<usize> = None;
    for idx in visible {
        if let Some(p) = prev {
            if idx > p + 1 {
                out.push(format!("... ({} lines omitted) ...", idx - p - 1));
            }
        } else if idx > 0 {
            out.push(format!("... ({} lines omitted) ...", idx));
        }
        out.push(format!("{}: {}", idx + 1, lines[idx]));
        prev = Some(idx);
    }
    if let Some(p) = prev {
        if p + 1 < lines.len() {
            out.push(format!("... ({} lines omitted) ...", lines.len() - 1 - p));
        }
    }
    out.join("\n")
}

fn is_scope_header(trimmed: &str) -> bool {
    const PREFIXES: &[&str] = &[
        "pub fn ", "fn ", "async fn ", "pub async fn ",
        "pub struct ", "struct ", "pub enum ", "enum ",
        "pub trait ", "trait ", "impl ", "mod ",
        "export function ", "function ", "export class ", "class ",
        "export interface ", "interface ", "def ", "async def ", "func ",
    ];
    PREFIXES.iter().any(|p| trimmed.starts_with(p))
}
