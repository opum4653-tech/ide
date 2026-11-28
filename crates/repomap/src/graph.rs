use std::collections::HashMap;
use std::path::{Path, PathBuf};

use anyhow::Result;
use ignore::WalkBuilder;
use petgraph::algo::page_rank;
use petgraph::graph::DiGraph;

use crate::ast::{extract_symbols, SymbolTag};

struct FileEntry {
    rel_path: String,
    tags: Vec<SymbolTag>,
    content: String,
}

/// Builds a PageRank-weighted RepoMap inspired by AI-Brain's repomap/graph.rs.
pub fn build_ranked_repomap(root: &Path, max_files: usize) -> Result<String> {
    let mut files = Vec::new();
    for entry in WalkBuilder::new(root).build().flatten() {
        if !entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
            continue;
        }
        let path = entry.into_path();
        if !is_source_file(&path) {
            continue;
        }
        if let Ok(content) = std::fs::read_to_string(&path) {
            if content.len() > 256_000 {
                continue;
            }
            let tags = extract_symbols(&path, &content);
            let rel_path = path
                .strip_prefix(root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            files.push(FileEntry {
                rel_path,
                tags,
                content,
            });
            if files.len() >= 400 {
                break;
            }
        }
    }

    let mut graph = DiGraph::<usize, ()>::new();
    let mut node_indices = Vec::with_capacity(files.len());
    let mut symbol_owners: HashMap<String, Vec<usize>> = HashMap::new();

    for (i, f) in files.iter().enumerate() {
        node_indices.push(graph.add_node(i));
        for t in &f.tags {
            symbol_owners.entry(t.name.clone()).or_default().push(i);
        }
    }

    for (src_idx, f) in files.iter().enumerate() {
        for (sym, owners) in &symbol_owners {
            if sym.len() >= 4 && f.content.contains(sym) {
                for &dst_idx in owners {
                    if src_idx != dst_idx {
                        graph.add_edge(node_indices[src_idx], node_indices[dst_idx], ());
                    }
                }
            }
        }
    }

    let ranks = if graph.node_count() > 0 {
        page_rank(&graph, 0.85_f64, 15)
    } else {
        Vec::new()
    };

    let mut ranked: Vec<(f64, &FileEntry)> = files
        .iter()
        .enumerate()
        .map(|(i, f)| (ranks.get(i).copied().unwrap_or(0.0), f))
        .collect();
    ranked.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));

    let mut out = String::new();
    for (_, f) in ranked.into_iter().take(max_files) {
        out.push_str(&format!("{}\n", f.rel_path));
        for t in f.tags.iter().take(12) {
            out.push_str(&format!("  L{}: {} {}\n", t.line, t.kind, t.name));
        }
    }
    Ok(out)
}

fn is_source_file(path: &PathBuf) -> bool {
    matches!(
        path.extension().and_then(|e| e.to_str()),
        Some("rs" | "ts" | "tsx" | "js" | "jsx" | "py" | "go" | "c" | "cpp" | "h" | "hpp" | "java")
    )
}
