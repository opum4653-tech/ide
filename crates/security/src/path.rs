use std::path::{Component, Path, PathBuf};

use anyhow::{bail, Result};

/// Resolves `target` relative to `workspace_root` and rejects traversal outside the workspace.
pub fn ensure_within_workspace(workspace_root: &Path, target: &Path) -> Result<PathBuf> {
    let joined = if target.is_absolute() {
        target.to_path_buf()
    } else {
        workspace_root.join(target)
    };

    let norm_root = normalize_lexical(workspace_root);
    let norm_target = normalize_lexical(&joined);
    if !norm_target.starts_with(&norm_root) {
        bail!(
            "path '{}' escapes workspace '{}'",
            norm_target.display(),
            norm_root.display()
        );
    }
    Ok(norm_target)
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            c => out.push(c.as_os_str()),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_escape_and_allows_inner_path() {
        let root = Path::new("workspace");
        assert!(ensure_within_workspace(root, Path::new("src/main.rs")).is_ok());
        assert!(ensure_within_workspace(root, Path::new("../secrets.txt")).is_err());
    }
}
