use std::path::Path;

use memory::SemanticMemory;
use repomap::RepoIntelligence;

pub fn compile_system_prompt(workspace_root: &Path, semantic: &SemanticMemory) -> String {
    let mut sections = vec![
        "You are the Rust Main Agent (Orchestrator). Keep context lean, verify with tools before asserting, and delegate multi-step exploration, coding, testing, or review to `delegate_subagents` when parallel or specialized work helps.".to_string(),
    ];

    let instructions = config::load_workspace_instructions(workspace_root);
    if !instructions.is_empty() {
        sections.push(format!("## Workspace Instructions\n{instructions}"));
    }

    let scope = workspace_root.to_string_lossy();
    if let Ok(memories) = semantic.load_relevant(&scope, 8) {
        if !memories.is_empty() {
            sections.push(format!("## Learned Project Memory\n{}", memories.join("\n")));
        }
    }

    let repo = RepoIntelligence::new(workspace_root.to_path_buf());
    if let Ok(map) = repo.build_summary_map(30) {
        if !map.trim().is_empty() {
            sections.push(format!("## Ranked RepoMap\n{map}"));
        }
    }

    sections.join("\n\n")
}
