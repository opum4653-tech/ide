use std::collections::HashSet;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RankedSnippet {
    pub path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub content: String,
    pub score: f64,
}

const STOPWORDS: &[&str] = &[
    "the", "and", "for", "with", "that", "this", "from", "into", "are", "was",
    "were", "have", "has", "not", "but", "can", "use", "using", "how", "what",
    "where", "when", "why", "which", "let", "const", "var", "pub", "return",
];

/// Pure-Rust BM25-inspired keyword + path relevance reranker.
pub fn rerank_snippets(query: &str, mut snippets: Vec<RankedSnippet>, top_k: usize) -> Vec<RankedSnippet> {
    let stop: HashSet<&str> = STOPWORDS.iter().copied().collect();
    let terms: Vec<String> = query
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .map(|s| s.to_ascii_lowercase())
        .filter(|s| s.len() >= 2 && !stop.contains(s.as_str()))
        .collect();

    if terms.is_empty() {
        snippets.truncate(top_k);
        return snippets;
    }

    for snip in &mut snippets {
        let lower_content = snip.content.to_ascii_lowercase();
        let lower_path = snip.path.to_ascii_lowercase();
        let mut score = 0.0_f64;
        for term in &terms {
            let tf = lower_content.matches(term.as_str()).count() as f64;
            if tf > 0.0 {
                // Saturating term frequency (BM25-style)
                score += (tf * 2.2) / (tf + 1.2);
            }
            if lower_path.contains(term.as_str()) {
                score += 1.5;
            }
        }
        // Slight preference for compact, focused snippets
        let len_penalty = 1.0 + (snip.content.len() as f64 / 4000.0);
        snip.score = score / len_penalty;
    }

    snippets.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    snippets.truncate(top_k);
    snippets
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranks_matching_snippet_higher() {
        let items = vec![
            RankedSnippet {
                path: "a.rs".into(),
                start_line: 1,
                end_line: 5,
                content: "fn unrelated() {}".into(),
                score: 0.0,
            },
            RankedSnippet {
                path: "brain.rs".into(),
                start_line: 10,
                end_line: 20,
                content: "pub fn run_turn_brain_orchestrator() {}".into(),
                score: 0.0,
            },
        ];
        let ranked = rerank_snippets("brain orchestrator", items, 1);
        assert_eq!(ranked.len(), 1);
        assert_eq!(ranked[0].path, "brain.rs");
    }
}
