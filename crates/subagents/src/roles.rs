use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum SubagentRole {
    Explorer,
    Coder,
    Terminal,
    Reviewer,
    Planner,
}

#[derive(Debug, Clone)]
pub struct SubagentRoleSpec {
    pub role: SubagentRole,
    pub name: &'static str,
    pub system_prompt: &'static str,
    pub allowed_tools: &'static [&'static str],
    pub max_steps: usize,
}

pub fn role_spec(role: SubagentRole) -> SubagentRoleSpec {
    match role {
        SubagentRole::Explorer => SubagentRoleSpec {
            role,
            name: "explorer",
            system_prompt: "You are an Explorer sub-agent. Use read-only search, relevant_context, find_files, memory_recall, and symbol/scope tools to locate exact files, definitions, and call sites.",
            allowed_tools: &["read_file", "hashline_read", "list_files", "find_files", "grep_search", "file_symbols", "file_scopes", "relevant_context", "memory_recall", "session_list", "git_status", "git_diff", "git_log", "web_fetch"],
            max_steps: 10,
        },
        SubagentRole::Coder => SubagentRoleSpec {
            role,
            name: "coder",
            system_prompt: "You are a Coder sub-agent. Implement the assigned change cleanly using hashline_read/hashline_edit, apply_patch, edit_file, write_file, and verify with diagnostics.",
            allowed_tools: &["read_file", "hashline_read", "hashline_edit", "edit_file", "apply_patch", "write_file", "list_files", "find_files", "grep_search", "file_symbols", "file_scopes", "relevant_context", "diagnostics", "rewind_list", "rewind_restore", "worktree_create", "worktree_remove"],
            max_steps: 12,
        },
        SubagentRole::Terminal => SubagentRoleSpec {
            role,
            name: "terminal",
            system_prompt: "You are a Terminal sub-agent. Run build, test, and diagnostic commands using run_command, pty_run, or diagnostics. Report exact exit codes and failures.",
            allowed_tools: &["run_command", "pty_run", "diagnostics", "read_file", "git_status", "git_diff"],
            max_steps: 8,
        },
        SubagentRole::Reviewer => SubagentRoleSpec {
            role,
            name: "reviewer",
            system_prompt: "You are a Reviewer sub-agent. Inspect git_diff, diagnostics, and modified files for bugs, edge cases, and regressions. Do not edit files.",
            allowed_tools: &["git_diff", "git_status", "read_file", "find_files", "grep_search", "file_symbols", "relevant_context", "diagnostics"],
            max_steps: 8,
        },
        SubagentRole::Planner => SubagentRoleSpec {
            role,
            name: "planner",
            system_prompt: "You are a Planner sub-agent. Break down the objective into concrete, minimal steps based on repository evidence.",
            allowed_tools: &["read_file", "list_files", "find_files", "grep_search", "file_symbols", "relevant_context"],
            max_steps: 8,
        },
    }
}
