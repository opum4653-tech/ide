use napi_derive::napi;
use std::path::Path;

#[napi(object)]
pub struct GitStatusSummary {
    pub branch: String,
    pub dirty: bool,
    pub staged_count: u32,
    pub modified_count: u32,
    pub untracked_count: u32,
    pub total_changed: u32,
}

pub fn git_status_summary_sync(repo_path: &str) -> Result<GitStatusSummary, String> {
    let repo = gix::discover(Path::new(repo_path)).map_err(|e| format!("gix discover failed: {e}"))?;
    let branch = match repo.head_name() {
        Ok(Some(name)) => name.shorten().to_string(),
        Ok(None) => "HEAD".to_string(),
        Err(_) => "unknown".to_string(),
    };

    let is_dirty = repo.is_dirty().map_err(|e| format!("gix is_dirty failed: {e}"))?;
    let mut staged_count = 0u32;
    let mut modified_count = 0u32;
    let mut untracked_count = 0u32;

    if let Ok(platform) = repo.status(gix::progress::Discard) {
        if let Ok(iter) = platform.into_iter(Vec::new()) {
            for item in iter.flatten() {
                match item {
                    gix::status::Item::IndexWorktree(iw) => {
                        use gix::status::index_worktree::Item as IwItem;
                        match iw {
                            IwItem::DirectoryContents { .. } => {
                                untracked_count = untracked_count.saturating_add(1);
                            }
                            IwItem::Modification { .. } | IwItem::Rewrite { .. } => {
                                modified_count = modified_count.saturating_add(1);
                            }
                        }
                    }
                    gix::status::Item::TreeIndex(_) => {
                        staged_count = staged_count.saturating_add(1);
                    }
                }
            }
        }
    }

    let total_changed = staged_count
        .saturating_add(modified_count)
        .saturating_add(untracked_count);

    Ok(GitStatusSummary {
        branch,
        dirty: is_dirty || total_changed > 0,
        staged_count,
        modified_count,
        untracked_count,
        total_changed,
    })
}
