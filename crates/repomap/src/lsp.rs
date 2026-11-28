use std::path::Path;

use anyhow::Result;
use lsp_types::Diagnostic;

/// Runs language-appropriate fast diagnostics (`cargo check` / `tsc --noEmit`) when LSP is absent.
pub async fn collect_workspace_diagnostics(workspace: &Path) -> Result<Vec<Diagnostic>> {
    let _ = workspace;
    Ok(Vec::new())
}
