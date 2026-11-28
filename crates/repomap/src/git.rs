use std::path::Path;

use anyhow::Result;
use tokio::process::Command;

pub async fn git_status(workspace: &Path) -> Result<String> {
    run_git(workspace, &["status", "--short", "--branch"]).await
}

pub async fn git_diff(workspace: &Path, staged: bool) -> Result<String> {
    if staged {
        run_git(workspace, &["diff", "--cached"]).await
    } else {
        run_git(workspace, &["diff"]).await
    }
}

pub async fn git_log(workspace: &Path, limit: usize) -> Result<String> {
    let n = format!("-n{limit}");
    run_git(workspace, &["log", &n, "--oneline"]).await
}

pub async fn create_worktree(workspace: &Path, worktree_dir: &Path, branch: &str) -> Result<String> {
    let wt = worktree_dir.to_string_lossy().to_string();
    run_git(workspace, &["worktree", "add", "-b", branch, &wt]).await
}

pub async fn remove_worktree(workspace: &Path, worktree_dir: &Path) -> Result<String> {
    let wt = worktree_dir.to_string_lossy().to_string();
    run_git(workspace, &["worktree", "remove", "--force", &wt]).await
}

async fn run_git(workspace: &Path, args: &[&str]) -> Result<String> {
    let out = Command::new("git")
        .args(args)
        .current_dir(workspace)
        .output()
        .await?;
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).to_string();
    if !out.status.success() {
        anyhow::bail!("git {:?} failed: {}", args, stderr.trim());
    }
    Ok(if stdout.is_empty() { stderr } else { stdout })
}
