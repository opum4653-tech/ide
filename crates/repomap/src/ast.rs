use std::path::Path;

use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SymbolTag {
    pub name: String,
    pub kind: String,
    pub line: usize,
    pub signature: String,
}

/// Language-aware symbol extractor (Rust, TS/JS, Python, Go, C/C++).
pub fn extract_symbols(path: &Path, content: &str) -> Vec<SymbolTag> {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    let pattern = match ext {
        "rs" => r"(?m)^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?(?:async[ \t]+)?(fn|struct|enum|trait|impl|mod|type)[ \t]+([A-Za-z_][A-Za-z0-9_]*)",
        "ts" | "tsx" | "js" | "jsx" => r"(?m)^[ \t]*(?:export[ \t]+)?(?:default[ \t]+)?(?:async[ \t]+)?(function|class|interface|type|const|enum)[ \t]+([A-Za-z_$][A-Za-z0-9_$]*)",
        "py" => r"(?m)^[ \t]*(?:async[ \t]+)?(def|class)[ \t]+([A-Za-z_][A-Za-z0-9_]*)",
        "go" => r"(?m)^[ \t]*(func|type)[ \t]+(?:\([^)]*\)[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)",
        _ => r"(?m)^[ \t]*(class|struct|function|fn|def)[ \t]+([A-Za-z_][A-Za-z0-9_]*)",
    };

    let Ok(re) = Regex::new(pattern) else {
        return Vec::new();
    };
    let mut tags = Vec::new();
    for (idx, line_str) in content.lines().enumerate() {
        if let Some(caps) = re.captures(line_str) {
            let kind = caps.get(1).map(|m| m.as_str()).unwrap_or("symbol");
            let name = caps.get(2).map(|m| m.as_str()).unwrap_or("");
            if !name.is_empty() {
                tags.push(SymbolTag {
                    name: name.to_string(),
                    kind: kind.to_string(),
                    line: idx + 1,
                    signature: line_str.trim().chars().take(120).collect(),
                });
            }
        }
    }
    tags
}
