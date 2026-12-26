use ignore::WalkBuilder;
use napi_derive::napi;
use rayon::prelude::*;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;

const DEFAULT_MAX_FILE_BYTES: u64 = 300_000;

const HARD_SKIP_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    "dist",
    "out",
    "build",
    ".next",
    ".turbo",
    ".cache",
    "coverage",
    "__pycache__",
    "target",
    "vendor",
    ".dev",
    ".app",
    ".ninide",
    ".appTrash",
];

#[napi(object)]
pub struct WalkOptions {
    pub max_file_bytes: Option<u32>,
    pub compute_hash: Option<bool>,
    pub include_hidden: Option<bool>,
    pub max_files: Option<u32>,
}

#[napi(object)]
pub struct WalkedFileEntry {
    pub rel_path: String,
    pub size_bytes: u32,
    pub mtime_ms: f64,
    pub sha256: Option<String>,
}

fn is_skipped_dir_name(name: &str) -> bool {
    HARD_SKIP_DIRS.iter().any(|skip| *skip == name)
}

fn to_rel_posix(root: &std::path::Path, file_path: &std::path::Path) -> Option<String> {
    let rel = file_path.strip_prefix(root).ok()?;
    let parts: Vec<String> = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    if parts.is_empty() {
        return None;
    }
    Some(parts.join("/"))
}

pub fn walk_files_sync(root: &str, options: Option<&WalkOptions>) -> Result<Vec<WalkedFileEntry>, String> {
    let root_path = PathBuf::from(root);
    if !root_path.exists() {
        return Ok(Vec::new());
    }
    let canonical_root = fs::canonicalize(&root_path).unwrap_or(root_path);
    let max_bytes = options
        .and_then(|o| o.max_file_bytes)
        .map(u64::from)
        .unwrap_or(DEFAULT_MAX_FILE_BYTES);
    let compute_hash = options.and_then(|o| o.compute_hash).unwrap_or(false);
    let include_hidden = options.and_then(|o| o.include_hidden).unwrap_or(false);
    let max_files = options.and_then(|o| o.max_files).map(|v| v as usize);

    let mut builder = WalkBuilder::new(&canonical_root);
    builder
        .hidden(!include_hidden)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            if entry.file_type().is_some_and(|ft| ft.is_dir()) {
                let name = entry.file_name().to_string_lossy();
                return !is_skipped_dir_name(&name);
            }
            true
        });

    let mut candidate_paths: Vec<PathBuf> = Vec::new();
    for entry in builder.build().flatten() {
        if !entry.file_type().is_some_and(|ft| ft.is_file()) {
            continue;
        }
        candidate_paths.push(entry.into_path());
        if let Some(limit) = max_files {
            if candidate_paths.len() >= limit {
                break;
            }
        }
    }

    let mut entries: Vec<WalkedFileEntry> = candidate_paths
        .into_par_iter()
        .filter_map(|path| {
            let meta = fs::metadata(&path).ok()?;
            let len = meta.len();
            if len > max_bytes {
                return None;
            }
            let rel_path = to_rel_posix(&canonical_root, &path)?;
            let mtime_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as f64)
                .unwrap_or(0.0);
            let sha256 = if compute_hash {
                let bytes = fs::read(&path).ok()?;
                let mut hasher = Sha256::new();
                hasher.update(&bytes);
                Some(format!("{:x}", hasher.finalize()))
            } else {
                None
            };
            Some(WalkedFileEntry {
                rel_path,
                size_bytes: len.min(u64::from(u32::MAX)) as u32,
                mtime_ms,
                sha256,
            })
        })
        .collect();

    entries.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    Ok(entries)
}
