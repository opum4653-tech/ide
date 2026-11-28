use std::path::Path;

/// Discover and concatenate workspace instruction files (`AGENTS.md`, `.agents/AGENTS.md`).
pub fn load_workspace_instructions(workspace_root: &Path) -> String {
    let candidates = [
        workspace_root.join("AGENTS.md"),
        workspace_root.join(".agents").join("AGENTS.md"),
    ];
    let mut out = Vec::new();
    for path in candidates {
        if path.is_file() {
            if let Ok(text) = std::fs::read_to_string(&path) {
                let trimmed = text.trim();
                if !trimmed.is_empty() {
                    out.push(format!("<!-- source: {} -->\n{}", path.display(), trimmed));
                }
            }
        }
    }
    out.join("\n\n")
}
