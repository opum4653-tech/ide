mod ast;
mod git;
mod scrub;
mod tokens;
mod walk;

use ast::NativeParsedCodeResult;
use git::GitStatusSummary;
use napi_derive::napi;
use scrub::ScrubSecretsResult;
use walk::{WalkOptions, WalkedFileEntry};

#[napi]
pub fn native_indexer_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[napi]
pub async fn walk_files(root: String, options: Option<WalkOptions>) -> napi::Result<Vec<WalkedFileEntry>> {
    napi::tokio::task::spawn_blocking(move || walk::walk_files_sync(&root, options.as_ref()))
        .await
        .map_err(|e| napi::Error::from_reason(format!("walk task failed: {e}")))?
        .map_err(napi::Error::from_reason)
}

#[napi]
pub fn parse_file_symbols(rel_path: String, content: String) -> NativeParsedCodeResult {
    ast::parse_file_symbols_sync(&rel_path, &content)
}

#[napi]
pub async fn parse_file_symbols_async(rel_path: String, content: String) -> napi::Result<NativeParsedCodeResult> {
    napi::tokio::task::spawn_blocking(move || ast::parse_file_symbols_sync(&rel_path, &content))
        .await
        .map_err(|e| napi::Error::from_reason(format!("parse task failed: {e}")))
}

#[napi]
pub fn count_tokens(text: String, encoding: Option<String>) -> napi::Result<u32> {
    tokens::count_tokens_sync(&text, encoding.as_deref()).map_err(napi::Error::from_reason)
}

#[napi]
pub async fn count_tokens_async(text: String, encoding: Option<String>) -> napi::Result<u32> {
    napi::tokio::task::spawn_blocking(move || tokens::count_tokens_sync(&text, encoding.as_deref()))
        .await
        .map_err(|e| napi::Error::from_reason(format!("count_tokens task failed: {e}")))?
        .map_err(napi::Error::from_reason)
}

#[napi]
pub fn scrub_secrets(input: String, extra_patterns: Option<Vec<String>>) -> ScrubSecretsResult {
    scrub::scrub_secrets_sync(&input, extra_patterns.as_deref())
}

#[napi]
pub async fn scrub_secrets_async(input: String, extra_patterns: Option<Vec<String>>) -> napi::Result<ScrubSecretsResult> {
    napi::tokio::task::spawn_blocking(move || scrub::scrub_secrets_sync(&input, extra_patterns.as_deref()))
        .await
        .map_err(|e| napi::Error::from_reason(format!("scrub_secrets task failed: {e}")))
}

#[napi]
pub async fn git_status_summary(repo_path: String) -> napi::Result<GitStatusSummary> {
    napi::tokio::task::spawn_blocking(move || git::git_status_summary_sync(&repo_path))
        .await
        .map_err(|e| napi::Error::from_reason(format!("git status task failed: {e}")))?
        .map_err(napi::Error::from_reason)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_and_scrubber_work() {
        let count = tokens::count_tokens_sync("hello world rust", None).expect("token count");
        assert!(count >= 3);
        let scrubbed = scrub::scrub_secrets_sync("token=sk-ant-123456789012345678901234", None);
        assert_eq!(scrubbed.redacted_count, 1);
        assert!(scrubbed.text.contains("[REDACTED:ANTHROPIC_KEY]"));
    }

    #[test]
    fn tree_sitter_parses_typescript_symbols() {
        let res = ast::parse_file_symbols_sync(
            "demo.ts",
            "export function greetUser(name: string): string { return name; }\nclass Greeter {}",
        );
        assert!(res.ast_parsed);
        assert!(res.symbols.iter().any(|s| s.name == "greetUser"));
        assert!(res.symbols.iter().any(|s| s.name == "Greeter"));
    }
}
