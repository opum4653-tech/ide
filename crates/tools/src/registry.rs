use std::collections::HashMap;
use std::sync::Arc;

use protocol::ToolDefinition;

use crate::base::Tool;
use crate::diagnostics::DiagnosticsTool;
use crate::fs::{EditFileTool, ListFilesTool, ReadFileTool, WriteFileTool};
use crate::git::{GitDiffTool, GitLogTool, GitStatusTool};
use crate::hashline::{HashlineEditTool, HashlineReadTool};
use crate::mcp::McpCallTool;
use crate::memory::{MemoryRecallTool, MemorySaveTool};
use crate::patch::ApplyPatchTool;
use crate::pty::PtyRunTool;
use crate::search::{FileScopesTool, FindFilesTool, GrepTool, RelevantContextTool, SymbolsTool};
use crate::session::{RewindListTool, RewindRestoreTool, SessionListTool};
use crate::terminal::RunCommandTool;
use crate::web::WebFetchTool;
use crate::worktree::{WorktreeCreateTool, WorktreeRemoveTool};

#[derive(Default)]
pub struct ToolRegistry {
    tools: HashMap<String, Arc<dyn Tool>>,
}

impl ToolRegistry {
    pub fn register(&mut self, tool: Arc<dyn Tool>) {
        self.tools.insert(tool.name().to_string(), tool);
    }

    pub fn get(&self, name: &str) -> Option<Arc<dyn Tool>> {
        self.tools.get(name).cloned()
    }

    pub fn definitions(&self, allow_list: Option<&[String]>) -> Vec<ToolDefinition> {
        let mut defs: Vec<ToolDefinition> = self
            .tools
            .values()
            .filter(|t| {
                allow_list
                    .map(|list| list.iter().any(|allowed| allowed == t.name()))
                    .unwrap_or(true)
            })
            .map(|t| t.definition())
            .collect();
        defs.sort_by(|a, b| a.name.cmp(&b.name));
        defs
    }
}

pub fn build_default_registry() -> ToolRegistry {
    let mut reg = ToolRegistry::default();
    reg.register(Arc::new(ReadFileTool));
    reg.register(Arc::new(WriteFileTool));
    reg.register(Arc::new(EditFileTool));
    reg.register(Arc::new(ApplyPatchTool));
    reg.register(Arc::new(HashlineReadTool));
    reg.register(Arc::new(HashlineEditTool));
    reg.register(Arc::new(ListFilesTool));
    reg.register(Arc::new(GrepTool));
    reg.register(Arc::new(FindFilesTool));
    reg.register(Arc::new(SymbolsTool));
    reg.register(Arc::new(FileScopesTool));
    reg.register(Arc::new(RelevantContextTool));
    reg.register(Arc::new(DiagnosticsTool));
    reg.register(Arc::new(RunCommandTool));
    reg.register(Arc::new(PtyRunTool));
    reg.register(Arc::new(GitStatusTool));
    reg.register(Arc::new(GitDiffTool));
    reg.register(Arc::new(GitLogTool));
    reg.register(Arc::new(WorktreeCreateTool));
    reg.register(Arc::new(WorktreeRemoveTool));
    reg.register(Arc::new(WebFetchTool));
    reg.register(Arc::new(MemorySaveTool));
    reg.register(Arc::new(MemoryRecallTool));
    reg.register(Arc::new(SessionListTool));
    reg.register(Arc::new(RewindListTool));
    reg.register(Arc::new(RewindRestoreTool));
    reg.register(Arc::new(McpCallTool));
    reg
}
